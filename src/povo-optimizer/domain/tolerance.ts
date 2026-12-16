/**
 * 最適が切り替わる目安。結論と同じ定常値の評価器で求めるので、各セクションの数値は一致する。
 */

import {
  DAYS_PER_MONTH,
  DAYS_PER_YEAR,
  SUBSCRIPTION_DELIVERIES_PER_YEAR,
} from "../consts/model";
import { subscriptionDeliveriesForCount } from "./calendar";
import { dailyOf } from "./conversions";
import { div, mul, sub, units, valueOfExact } from "./exact";
import type { SteadyEvaluator } from "./strategies";
import { isUnlimited } from "./strategies";
import type { Evaluation } from "./types";
import type { WinnerTable } from "./winnerTable";

export type SwitchPoint = {
  /** この月平均（0.01GB 刻み）までは今の買い方の系統のまま。 */
  limitGb: number;
  next: Evaluation;
};

/**
 * 生成済みの一覧（0.01GB 刻み）を今の月平均から上（下）へたどり、買い方の系統（familyKey）が
 * 変わる最初の点を探す。返すのは今の系統のままでいる最後の点（表示する値ちょうどを入力しても、
 * 同じ系統が最適になる）。入力範囲の端まで変わらなければ null。
 * 一覧より上は、生成時に入力の上限まで最後の買い方が続くことを確かめてある。
 */
const scanSwitch = (
  evaluate: SteadyEvaluator,
  table: WinnerTable,
  avg: number,
  familyKey: string,
  direction: 1 | -1,
): SwitchPoint | null => {
  // 月平均を 0.01GB 単位で表した値。刻みに乗らない入力にも対応する。
  const at = avg * 100;
  const ordered =
    direction === 1 ? table.segments : [...table.segments].reverse();
  let limitGb = avg;
  for (const segment of ordered) {
    // 今の月平均の反対側（と今の点）にある区間は見ない。
    if (direction === 1 ? segment.to <= at + 1e-9 : segment.from >= at - 1e-9) {
      continue;
    }
    if (segment.familyKey === familyKey) {
      limitGb = (direction === 1 ? segment.to : segment.from) / 100;
      continue;
    }
    // 系統が変わる区間のうち、今の月平均にいちばん近い点。
    const first =
      direction === 1
        ? Math.max(segment.from, Math.floor(at + 1e-9) + 1)
        : Math.min(segment.to, Math.ceil(at - 1e-9) - 1);
    const next = evaluate(first / 100, { winnerOnly: true })[0];
    return next ? { limitGb, next } : null;
  }
  return null;
};

export const findSwitchPoints = (
  evaluate: SteadyEvaluator,
  table: WinnerTable,
  avg: number,
  winner: Evaluation,
): { upper: SwitchPoint | null; lower: SwitchPoint | null } => ({
  upper: scanSwitch(evaluate, table, avg, winner.familyKey, 1),
  lower: scanSwitch(evaluate, table, avg, winner.familyKey, -1),
});

export type Headroom =
  /** 最適で追加購入するトッピングの単価と、次点との差額がその何回分に当たるか。 */
  | { kind: "count"; diff: number; count: number; unitPrice: number }
  /** 補充が起きていない（追加購入の単価が決まらない）ので、差額だけを示す。 */
  | { kind: "amount"; diff: number };

/** 次点との差額と、それが最適の追加購入何回分に当たるか。 */
export const headroomOf = (
  winner: Evaluation,
  second: Evaluation | null,
): Headroom | null => {
  if (!second) return null;
  // 順位は円単位で比べるので、差も円に丸めた金額同士でとる（最適が上なので 0 以上）。
  const diff = Math.max(
    0,
    Math.round(second.annualCost) - Math.round(winner.annualCost),
  );
  if (winner.unitPrice === null || winner.unitPrice <= 0) {
    return { kind: "amount", diff };
  }
  // 追加で n 回買っても次点より厳密に安い最大の n（同額なら購入回数の少ない次点が上になる）。
  const count = diff > 0 ? Math.ceil(diff / winner.unitPrice) - 1 : 0;
  return { kind: "count", diff, count, unitPrice: winner.unitPrice };
};

export type CapacitySlack =
  | {
      kind: "annual";
      capacityGb: number;
      usageGb: number;
      slackGb: number;
      /** 365日ものの単独繰り返し（足りなければ買い直しを前倒しする）。 */
      repeat: boolean;
    }
  | {
      kind: "perBucket";
      capacityGb: number;
      validityDays: number;
      usablePerBuyGb: number;
      lostPerBuyGb: number;
    }
  | {
      kind: "monthly";
      capacityGb: number;
      /** 開始日から1年の配信のうち最も長い期間（日）。初回は最大34日になる。 */
      longestDays: number;
      /** 最も長い期間の使用量。 */
      longestUsageGb: number;
      slackGb: number;
    }
  | { kind: "unlimited" };

/** 開始日から1年分の配信のうち、最も長い配信期間（日）。 */
export const longestDeliveryDaysOf = (horizonStart: string): number => {
  const { deliveries } = subscriptionDeliveriesForCount(
    horizonStart,
    SUBSCRIPTION_DELIVERIES_PER_YEAR,
  );
  return deliveries.reduce(
    (longest, d) => Math.max(longest, d.expiryDay - d.day),
    0,
  );
};

/**
 * 容量 − days 日間の使用量（GB）。月平均の十進表記から有理数で求めるので、
 * ちょうど使い切る場合は 0 になる（浮動小数の誤差で「容量を超える」側に倒れない）。
 */
const slackGbOf = (capacityGb: number, avg: number, days: number): number =>
  valueOfExact(
    sub(
      units(capacityGb, 3000),
      mul(div(units(avg, 3000), DAYS_PER_MONTH), days),
    ),
  ) / 3000;

export const capacitySlackOf = (
  winner: Evaluation,
  avg: number,
  horizonStart: string,
): CapacitySlack => {
  const dailyGb = dailyOf(avg);
  const annualGb = dailyGb * DAYS_PER_YEAR;
  const base = winner.base;
  if (base && isUnlimited(base)) return { kind: "unlimited" };
  if (base && base.period.kind === "monthly") {
    const longestDays = longestDeliveryDaysOf(horizonStart);
    const longestUsageGb = dailyGb * longestDays;
    return {
      kind: "monthly",
      capacityGb: base.capacityGb,
      longestDays,
      longestUsageGb,
      slackGb: slackGbOf(base.capacityGb, avg, longestDays),
    };
  }
  if (base) {
    return {
      kind: "annual",
      capacityGb: base.capacityGb,
      usageGb: annualGb,
      slackGb: slackGbOf(base.capacityGb, avg, DAYS_PER_YEAR),
      repeat: false,
    };
  }
  const topping = winner.fill;
  if (!topping || isUnlimited(topping)) return { kind: "unlimited" };
  if (topping.period.days >= DAYS_PER_YEAR) {
    return {
      kind: "annual",
      capacityGb: topping.capacityGb,
      usageGb: annualGb,
      slackGb: slackGbOf(topping.capacityGb, avg, DAYS_PER_YEAR),
      repeat: true,
    };
  }
  const usablePerBuyGb = Math.min(
    topping.capacityGb,
    dailyGb * topping.period.days,
  );
  return {
    kind: "perBucket",
    capacityGb: topping.capacityGb,
    validityDays: topping.period.days,
    usablePerBuyGb,
    lostPerBuyGb: topping.capacityGb - usablePerBuyGb,
  };
};
