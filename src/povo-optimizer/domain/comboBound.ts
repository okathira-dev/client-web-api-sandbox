/**
 * 併用案の分枝限定法で使う、残りの期間にかかる代金の下限。
 *
 * ある時刻から集計の終わりまでに、跳ねる期間以外の日に使う量 G（GB）と、手持ちのバケットの期限より後で
 * 使う日数 L を賄うには、どのトッピングをどう組み合わせて買っても次を満たす必要がある。
 *   Σ 容量 × 本数 ≥ G、Σ 有効日数 × 本数 ≥ L
 * 本数を実数に緩めた最小の代金（線形計画）は、実際の代金を超えない。最適解は高々2種類の組み合わせなので、
 * 1種類と2種類の組をすべて調べる。使い放題の容量は「その期間の最大の1日の使用量 × 有効日数」とみなす。
 */

import { CAPACITY_EPSILON_GB } from "../consts/model";
import type { ScheduledPurchase, SimState, UsageProfile } from "./simulate";
import type { RollingTopping } from "./types";

export type ComboBound = {
  /** d 日目以降の、跳ねる期間以外の使用量の合計。 */
  usageFrom: number[];
  /** d 日目以降の、跳ねる期間以外で使用量がある日数。 */
  daysFrom: number[];
  /** d 日目以降の、跳ねる期間以外の1日の使用量の最大。 */
  maxRateFrom: number[];
  toppings: readonly RollingTopping[];
};

export const createComboBound = (
  profile: UsageProfile,
  spikeRanges: readonly { from: number; to: number }[],
  toppings: readonly RollingTopping[],
): ComboBound => {
  const days = profile.days;
  const rates = new Array<number>(days).fill(0);
  for (const segment of profile.segments) {
    for (let d = segment.from; d < segment.to && d < days; d++) {
      rates[d] = segment.rate;
    }
  }
  for (const { from, to } of spikeRanges) {
    for (let d = Math.max(from, 0); d <= to && d < days; d++) rates[d] = 0;
  }
  const usageFrom = new Array<number>(days + 1).fill(0);
  const daysFrom = new Array<number>(days + 1).fill(0);
  const maxRateFrom = new Array<number>(days + 1).fill(0);
  for (let d = days - 1; d >= 0; d--) {
    const rate = rates[d] as number;
    usageFrom[d] = (usageFrom[d + 1] as number) + rate;
    daysFrom[d] =
      (daysFrom[d + 1] as number) + (rate > CAPACITY_EPSILON_GB ? 1 : 0);
    maxRateFrom[d] = Math.max(maxRateFrom[d + 1] as number, rate);
  }
  return { usageFrom, daysFrom, maxRateFrom, toppings };
};

/** Σ cap·x ≥ gb、Σ days·x ≥ span、x ≥ 0 のもとでの Σ price·x の最小（線形計画）。 */
const coverCostLowerBound = (
  items: readonly { price: number; cap: number; days: number }[],
  gb: number,
  span: number,
): number => {
  if (gb <= CAPACITY_EPSILON_GB && span <= 0) return 0;
  let best = Number.POSITIVE_INFINITY;
  for (const item of items) {
    const x = Math.max(gb / item.cap, span / item.days);
    best = Math.min(best, item.price * x);
  }
  for (let i = 0; i < items.length; i++) {
    const a = items[i] as (typeof items)[number];
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j] as (typeof items)[number];
      const det = a.cap * b.days - b.cap * a.days;
      if (Math.abs(det) < 1e-12) continue;
      const xa = (gb * b.days - b.cap * span) / det;
      const xb = (a.cap * span - gb * a.days) / det;
      if (xa < 0 || xb < 0) continue;
      best = Math.min(best, a.price * xa + b.price * xb);
    }
  }
  return Number.isFinite(best) ? best : 0;
};

/**
 * 時刻 from（日の始め）以降に、手持ちのバケットと予定購入のほかに最低限かかる代金。
 * 手持ちの残量・予定購入の容量はすべて使えるものとし、期限までの日は賄えるものとする（下限なので楽観的に見る）。
 */
export const futureCostLowerBound = (
  bound: ComboBound,
  state: SimState,
  futureScheduled: readonly ScheduledPurchase[],
  from: number,
): number => {
  const days = bound.usageFrom.length - 1;
  if (from >= days) return 0;
  let freeGb = 0;
  let coveredUntil = from;
  let unlimitedUntil = from;
  for (const lot of state.lots) {
    coveredUntil = Math.max(coveredUntil, lot.expiry);
    if (lot.unlimited) unlimitedUntil = Math.max(unlimitedUntil, lot.expiry);
    else freeGb += lot.remaining;
  }
  for (const purchase of futureScheduled) {
    coveredUntil = Math.max(coveredUntil, purchase.expiryDay);
    if (!Number.isFinite(purchase.capacityGb)) {
      unlimitedUntil = Math.max(unlimitedUntil, purchase.expiryDay);
    } else {
      freeGb += purchase.capacityGb * (purchase.count ?? 1);
    }
  }
  // 使い放題の期限までに使う分は無料。期限が日の途中なら、その日はまるごと無料とみなす。
  const paidFrom = Math.min(days, Math.max(from, Math.ceil(unlimitedUntil)));
  const gb = Math.max(0, (bound.usageFrom[paidFrom] as number) - freeGb);
  const spanFrom = Math.min(days, Math.max(from, Math.ceil(coveredUntil)));
  const span = bound.daysFrom[spanFrom] as number;
  const maxRate = bound.maxRateFrom[from] as number;
  const items = bound.toppings.map((topping) => ({
    price: topping.price,
    cap: Number.isFinite(topping.capacityGb)
      ? topping.capacityGb
      : Math.max(maxRate, CAPACITY_EPSILON_GB) * topping.period.days,
    days: topping.period.days,
  }));
  return coverCostLowerBound(items, gb, span);
};
