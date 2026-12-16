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
import type { GridPoint } from "./winnerGrid";

export type SwitchPoint = {
  /** この月平均（0.01GB 刻み）までは今の買い方の系統のまま。 */
  limitGb: number;
  next: Evaluation;
};

/**
 * 0.05GB 刻みの一覧を今の月平均から上（下）へたどり、買い方の系統（familyKey）が
 * 変わる最初の点を探す。見つけた刻みの間は、入力と同じ 0.01GB 刻みの点を評価器で調べ、
 * 今の系統のままでいる最後の点を返す（表示する値ちょうどを入力しても、同じ系統が最適になる）。
 * 入力範囲の端まで変わらなければ null。
 */
const scanSwitch = (
  evaluate: SteadyEvaluator,
  grid: readonly GridPoint[],
  avg: number,
  familyKey: string,
  direction: 1 | -1,
): SwitchPoint | null => {
  const ordered = direction === 1 ? grid : [...grid].reverse();
  let same = avg;
  for (const point of ordered) {
    if (direction === 1 ? point.avg <= avg : point.avg >= avg) continue;
    if (point.winner.familyKey === familyKey) {
      same = point.avg;
      continue;
    }
    // same と point の間にある 0.01GB 刻みの点（0.01GB 単位の整数）。両端は含めない。
    const first =
      direction === 1
        ? Math.floor(same * 100 + 1e-9) + 1
        : Math.ceil(same * 100 - 1e-9) - 1;
    let count = (point.hundredths - first) * direction;
    let limitGb = same;
    let next = point.winner;
    // 今の系統が続く点の数を二分探索で求める（間で系統が変わるのは1回として扱う）。
    let kept = 0;
    while (kept < count) {
      const mid = kept + Math.floor((count - kept) / 2);
      const midAvg = (first + mid * direction) / 100;
      const midWinner = evaluate(midAvg, { winnerOnly: true })[0];
      if (midWinner && midWinner.familyKey !== familyKey) {
        count = mid;
        next = midWinner;
      } else {
        kept = mid + 1;
        limitGb = midAvg;
      }
    }
    return { limitGb, next };
  }
  return null;
};

export const findSwitchPoints = (
  evaluate: SteadyEvaluator,
  grid: readonly GridPoint[],
  avg: number,
  winner: Evaluation,
): { upper: SwitchPoint | null; lower: SwitchPoint | null } => ({
  upper: scanSwitch(evaluate, grid, avg, winner.familyKey, 1),
  lower: scanSwitch(evaluate, grid, avg, winner.familyKey, -1),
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
