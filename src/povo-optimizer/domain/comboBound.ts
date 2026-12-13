/**
 * イベント分を別に買う案の分枝限定法で使う、残りの期間にかかる代金の下限。
 *
 * ある時刻から集計の終わりまでの使用量は、手持ちの残量・予定購入の容量・使い放題・これから買う
 * トッピングのどれかで賄う。イベントの日（跳ねる期間の日）のうち使い放題で賄う日を k 日とすると、
 *   使い放題の代金 ≥ k × （使い放題の1日あたりの最安値）
 * 残り（通常の日と、使い放題で賄わないイベントの日）の量 G と、手持ちのバケットの期限より後の
 * 通常の日数 L を、トッピングを買って賄うには次を満たす必要がある。
 *   Σ 容量 × 本数 ≥ G、Σ 有効日数 × 本数 ≥ L
 * 本数を実数に緩めた最小の代金（線形計画）は実際の代金を超えない。最適解は高々2種類の組み合わせなので、
 * 1種類と2種類の組をすべて調べる。通常の日に置く使い放題の容量は「通常の日の最大の1日の使用量 × 有効日数」
 * とみなす。
 * さらに、通常の日の使用量 N は、1本あたり「min(容量, 通常の日の最大の1日の使用量 × 有効日数)」までしか
 * 賄えない（通常の日には1日にその量までしか使わないので、大容量でも期限までに使い切れない）。手持ち・予定の
 * バケットも同じ上限で差し引いた残りを N' として、
 *   Σ 容量 × 本数 ≥ G、Σ min(容量, 最大の使用量 × 有効日数) × 本数 ≥ N'
 * の線形計画も解き、2つの下限の大きい方をとる（どちらも実際の代金を超えない）。
 * k は使用量の多いイベントの日から選ぶのが最も有利で、代金は k について凸なので二分探索で最小にする。
 */

import { CAPACITY_EPSILON_GB } from "../consts/model";
import type { ScheduledPurchase, SimState, UsageProfile } from "./simulate";
import type { RollingTopping } from "./types";

type SpikeTail = {
  /** 使用量の多い順に並べたイベントの日の使用量の累積和（先頭は 0）。 */
  prefix: number[];
};

export type ComboBound = {
  /** d 日目以降の、イベントの日以外の使用量の合計。 */
  usageFrom: number[];
  /** d 日目以降の、イベントの日以外で使用量がある日数。 */
  daysFrom: number[];
  /** d 日目以降の、イベントの日以外の1日の使用量の最大。 */
  maxRateFrom: number[];
  /** イベントの日（日付順）とその日の使用量。 */
  spikeDays: readonly { day: number; usage: number }[];
  /** 使い放題の1日あたりの最安値。使い放題がなければ Infinity。 */
  unlimitedPerDay: number;
  toppings: readonly RollingTopping[];
  /** 開始日ごとの SpikeTail。 */
  tails: Map<number, SpikeTail>;
  /** 通常の日の最大の使用量ごとの、線形計画で使うトッピング（効率の凸包に載るものだけ）。 */
  itemsByRate: Map<number, LpItem[]>;
  /** 同じく、days の代わりに通常の日に賄える量の上限を持つトッピング。 */
  normalItemsByRate: Map<number, LpItem[]>;
};

type LpItem = { price: number; cap: number; days: number };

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
  const spikeDays: { day: number; usage: number }[] = [];
  for (const { from, to } of spikeRanges) {
    for (let d = Math.max(from, 0); d <= to && d < days; d++) {
      const usage = rates[d] as number;
      if (usage > CAPACITY_EPSILON_GB) spikeDays.push({ day: d, usage });
      rates[d] = 0;
    }
  }
  spikeDays.sort((a, b) => a.day - b.day);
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
  let unlimitedPerDay = Number.POSITIVE_INFINITY;
  for (const topping of toppings) {
    if (!Number.isFinite(topping.capacityGb)) {
      unlimitedPerDay = Math.min(
        unlimitedPerDay,
        topping.price / topping.period.days,
      );
    }
  }
  return {
    usageFrom,
    daysFrom,
    maxRateFrom,
    spikeDays,
    unlimitedPerDay,
    toppings,
    tails: new Map(),
    itemsByRate: new Map(),
    normalItemsByRate: new Map(),
  };
};

const cross = (o: LpItem, a: LpItem, b: LpItem) =>
  (a.cap / a.price - o.cap / o.price) * (b.days / b.price - o.days / o.price) -
  (a.days / a.price - o.days / o.price) * (b.cap / b.price - o.cap / o.price);

/**
 * 1円あたりの容量・日数の点の、右上の凸包に載るトッピングだけを残す。
 * 凸包の内側のトッピングは、両隣の組み合わせより割高なので線形計画の最適解に現れない。
 */
const hullItems = (items: readonly LpItem[]): LpItem[] => {
  const sorted = [...items].sort(
    (a, b) =>
      a.cap / a.price - b.cap / b.price || b.days / b.price - a.days / a.price,
  );
  // 容量の効率が上がるにつれて日数の効率が下がる（パレート最適な）ものだけ。
  const pareto: LpItem[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const item = sorted[i] as LpItem;
    const last = pareto[pareto.length - 1];
    if (!last || item.days / item.price > last.days / last.price) {
      pareto.push(item);
    }
  }
  pareto.reverse();
  const hull: LpItem[] = [];
  for (const item of pareto) {
    while (
      hull.length >= 2 &&
      cross(
        hull[hull.length - 2] as LpItem,
        hull[hull.length - 1] as LpItem,
        item,
      ) >= 0
    ) {
      hull.pop();
    }
    hull.push(item);
  }
  return hull;
};

const itemsOf = (bound: ComboBound, maxRate: number): LpItem[] => {
  const cached = bound.itemsByRate.get(maxRate);
  if (cached) return cached;
  const items = hullItems(
    bound.toppings.map((topping) => ({
      price: topping.price,
      cap: Number.isFinite(topping.capacityGb)
        ? topping.capacityGb
        : Math.max(maxRate, CAPACITY_EPSILON_GB) * topping.period.days,
      days: topping.period.days,
    })),
  );
  bound.itemsByRate.set(maxRate, items);
  return items;
};

/** 1本が通常の日に賄える量の上限：min(容量, 通常の日の最大の使用量 × 有効日数)。 */
const normalReachOf = (capacityGb: number, maxRate: number, days: number) =>
  Math.min(capacityGb, maxRate * Math.max(0, days));

/** days の代わりに、通常の日に賄える量の上限を持たせたトッピング。 */
const normalItemsOf = (bound: ComboBound, maxRate: number): LpItem[] => {
  const cached = bound.normalItemsByRate.get(maxRate);
  if (cached) return cached;
  const rate = Math.max(maxRate, CAPACITY_EPSILON_GB);
  const items = hullItems(
    bound.toppings.map((topping) => {
      const reach = normalReachOf(
        topping.capacityGb,
        rate,
        topping.period.days,
      );
      return {
        price: topping.price,
        cap: Number.isFinite(topping.capacityGb) ? topping.capacityGb : reach,
        days: reach,
      };
    }),
  );
  bound.normalItemsByRate.set(maxRate, items);
  return items;
};

/** 日 start 以降のイベントの日の使用量（多い順の累積和）。 */
const spikeTailOf = (bound: ComboBound, start: number): SpikeTail => {
  const cached = bound.tails.get(start);
  if (cached) return cached;
  const usages = bound.spikeDays
    .filter(({ day }) => day >= start)
    .map(({ usage }) => usage)
    .sort((a, b) => b - a);
  const prefix = [0];
  for (const usage of usages) {
    prefix.push((prefix[prefix.length - 1] as number) + usage);
  }
  const tail = { prefix };
  bound.tails.set(start, tail);
  return tail;
};

/** Σ cap·x ≥ gb、Σ days·x ≥ span、x ≥ 0 のもとでの Σ price·x の最小（線形計画）。days は2つ目の制約の係数。 */
const coverCostLowerBound = (
  items: readonly LpItem[],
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
  const normalGb = bound.usageFrom[paidFrom] as number;
  const { prefix } = spikeTailOf(bound, paidFrom);
  const spikeCount = prefix.length - 1;
  const spikeGb = prefix[spikeCount] as number;
  const spanFrom = Math.min(days, Math.max(from, Math.ceil(coveredUntil)));
  const span = bound.daysFrom[spanFrom] as number;
  const maxRate = bound.maxRateFrom[from] as number;
  const items = itemsOf(bound, maxRate);
  const normalItems = normalItemsOf(bound, maxRate);
  // 手持ち・予定のバケットが通常の日に賄える量の上限。使い放題の分は paidFrom で除いてある。
  let freeNormalGb = 0;
  for (const lot of state.lots) {
    if (lot.unlimited) continue;
    freeNormalGb += Math.min(
      lot.remaining,
      maxRate * Math.max(0, lot.expiry - from),
    );
  }
  for (const purchase of futureScheduled) {
    if (!Number.isFinite(purchase.capacityGb)) continue;
    freeNormalGb +=
      (purchase.count ?? 1) *
      normalReachOf(
        purchase.capacityGb,
        maxRate,
        purchase.expiryDay - purchase.day,
      );
  }
  const normalNeedGb = Math.max(0, normalGb - freeNormalGb);
  // 使用量の多いイベントの日から k 日を使い放題で賄うときの下限。二分探索で同じ k を何度も求めるので覚える。
  // 通常の日に賄う量が残っていなければ、2つ目の線形計画は1つ目を超えないので解かない。
  const memo = new Map<number, number>();
  const costWith = (k: number) => {
    const cached = memo.get(k);
    if (cached !== undefined) return cached;
    const gb = Math.max(0, normalGb + spikeGb - (prefix[k] as number) - freeGb);
    const paid = coverCostLowerBound(items, gb, span);
    const value =
      (k > 0 ? k * bound.unlimitedPerDay : 0) +
      (normalNeedGb > CAPACITY_EPSILON_GB
        ? Math.max(paid, coverCostLowerBound(normalItems, gb, normalNeedGb))
        : paid);
    memo.set(k, value);
    return value;
  };
  if (!Number.isFinite(bound.unlimitedPerDay) || spikeCount === 0) {
    return costWith(0);
  }
  // costWith は k について凸。増分が負でなくなる最初の k を二分探索で探す。
  let lo = 0;
  let hi = spikeCount;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (costWith(mid + 1) - costWith(mid) >= 0) hi = mid;
    else lo = mid + 1;
  }
  return costWith(lo);
};
