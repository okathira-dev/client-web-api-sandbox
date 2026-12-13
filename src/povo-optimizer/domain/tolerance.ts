/**
 * 最適が切り替わる目安。結論と同じ定常値の評価器で求めるので、各セクションの数値は一致する。
 */

import { DAYS_PER_YEAR, SWITCH_BISECT_ITERATIONS } from "../consts/model";
import { dailyOf } from "./conversions";
import type { SteadyEvaluator } from "./strategies";
import { isUnlimited } from "./strategies";
import type { Evaluation } from "./types";
import type { GridPoint } from "./winnerGrid";

export type SwitchPoint = {
  /** この月平均までは今の買い方の系統のまま。 */
  limitGb: number;
  next: Evaluation;
};

/**
 * 0.05GB 刻みの一覧を今の月平均から上（下）へたどり、買い方の系統（familyKey）が
 * 変わる最初の点を探す。見つけた刻みの間は評価器の二分探索で詰める。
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
    let lo = same;
    let hi = point.avg;
    let next = point.winner;
    for (let i = 0; i < SWITCH_BISECT_ITERATIONS; i++) {
      const mid = (lo + hi) / 2;
      const midWinner = evaluate(mid, { winnerOnly: true })[0];
      if (midWinner && midWinner.familyKey !== familyKey) {
        hi = mid;
        next = midWinner;
      } else {
        lo = mid;
      }
    }
    return { limitGb: lo, next };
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

/** 次点との差額と、それが最適の追加購入何回分に当たるか。 */
export const headroomOf = (winner: Evaluation, second: Evaluation | null) => {
  if (!second) return null;
  const diff = second.annualCost - winner.annualCost;
  const count =
    winner.unitPrice > 0
      ? Math.floor((Math.round(diff) + 1e-9) / winner.unitPrice)
      : 0;
  return { diff, count, unitPrice: winner.unitPrice };
};

export type CapacitySlack =
  | {
      kind: "annual";
      capacityGb: number;
      usageGb: number;
      slackGb: number;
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
      /** 31日の月の使用量。 */
      longMonthUsageGb: number;
      slackGb: number;
    }
  | { kind: "unlimited" };

export const capacitySlackOf = (
  winner: Evaluation,
  avg: number,
): CapacitySlack => {
  const dailyGb = dailyOf(avg);
  const annualGb = dailyGb * DAYS_PER_YEAR;
  const base = winner.base;
  if (base && base.period.kind === "monthly") {
    const longMonthUsageGb = dailyGb * 31;
    return {
      kind: "monthly",
      capacityGb: base.capacityGb,
      longMonthUsageGb,
      slackGb: base.capacityGb - longMonthUsageGb,
    };
  }
  if (base) {
    return {
      kind: "annual",
      capacityGb: base.capacityGb,
      usageGb: annualGb,
      slackGb: base.capacityGb - annualGb,
    };
  }
  const topping = winner.fill;
  if (!topping || isUnlimited(topping)) return { kind: "unlimited" };
  if (topping.period.days >= DAYS_PER_YEAR) {
    return {
      kind: "annual",
      capacityGb: topping.capacityGb,
      usageGb: annualGb,
      slackGb: topping.capacityGb - annualGb,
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
