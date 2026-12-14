/**
 * 元の買い方ごとの下限（補充の本数から見積もる）。
 *
 * 元の買い方では、手持ちがすべて尽きたときにだけ補充トッピング F を買う。ある時刻から先の代金は
 *   これから選ぶ期間ごとのバケットの代金 ＋ F の本数 × F の価格 ＋ 残りの予定購入
 * で、F の本数は次の2つを下回らない。
 * - 量：F で賄う量 ÷ F の容量。F で賄う量 ≥ 残りの使用量 − ほかのバケットが賄える量。
 * - 時間：F が有効な時間 ÷ F の有効日数。使用量がある時間のうち、ほかのバケットで賄えない時間は
 *   F が有効でなければならない（使い切っていれば不足になる）。
 * ほかのバケットが賄える分（ここでは「貢献」と呼ぶ）は、1本ずつ楽観的に見積もる。
 * - 量：min(容量, 有効期間内の使用量)。
 * - 時間：min(容量 ÷ 残りの日の最小の使用量, 有効期間の長さ)。使い放題は有効期間内の使用量・日数。
 * 重なる分を二重に数えるが、多めに見積もる分には下限は実際を超えない。
 *
 * 期間ごとの選び方の代金と貢献から、「後ろの期間で貢献 y 以上を得る最小の代金」K(y) を後ろから
 * 動的計画法で作っておき（元の買い方によらないので1回だけ作る）、各枝で
 *   min over y { K(y) + F の価格 × ⌈max(0, 必要な分 − 手持ちの貢献 − y) ÷ F の1本の分⌉ }
 * を求める。貢献は刻みに切り上げ、必要な分はそのまま使うので、下限は実際の代金を超えない。
 * 使い放題の選び方は「1日あたりの最安値 × 日数」で、跳ねた日と期間の後に続く日から使用量の多い日を
 * 選べるものとして見積もる（前の期間の使い放題で覆われる日の扱いによらず、実際の代金を超えない）。
 * F がない買い方は不足が出せないので、貢献だけで必要な分をすべて満たす必要がある。
 */

import { CAPACITY_EPSILON_GB } from "../consts/model";
import type { ScheduledPurchase, SimState, UsageProfile } from "./simulate";
import type { SpikeGroup, SpikeOption } from "./spikeCombo";
import type { RollingTopping } from "./types";

/** 量（GB）の表の刻みの数。 */
const GB_CELLS = 512;
/** 時間（日）の表の刻み（日）。 */
const DAY_STEP = 0.5;

type Table = {
  /** 刻みの大きさ。 */
  step: number;
  /** 刻みの数（貢献 0〜cells × step）。 */
  cells: number;
  /** k[j][y]：期間 j 以降の選び方で、貢献 y × step 以上を得る最小の代金。 */
  k: Float64Array[];
};

export type CreditBound = {
  days: number;
  /** cumGb[d]：d 日目の始めまでの使用量の合計。 */
  cumGb: Float64Array;
  /** cumDays[d]：d 日目の始めまでの、使用量がある日数。 */
  cumDays: Float64Array;
  /** minRateFrom[d]：d 日目以降の、使用量がある日の最小の使用量。 */
  minRateFrom: Float64Array;
  rate: Float64Array;
  gb: Table;
  time: Table;
};

const usageBetween = (
  cum: Float64Array,
  rate: Float64Array,
  from: number,
  to: number,
) => {
  const days = rate.length;
  const a = Math.max(0, Math.min(from, days));
  const b = Math.max(a, Math.min(to, days));
  const at = (t: number) => {
    const d = Math.floor(t);
    if (d >= days) return cum[days] as number;
    return (cum[d] as number) + (rate[d] as number) * (t - d);
  };
  return at(b) - at(a);
};

/** [from, to) のうち使用量がある時間（日）。 */
const demandDaysBetween = (bound: CreditBound, from: number, to: number) => {
  const days = bound.days;
  const a = Math.max(0, Math.min(from, days));
  const b = Math.max(a, Math.min(to, days));
  const at = (t: number) => {
    const d = Math.floor(t);
    if (d >= days) return bound.cumDays[days] as number;
    return (
      (bound.cumDays[d] as number) +
      ((bound.rate[d] as number) > CAPACITY_EPSILON_GB ? t - d : 0)
    );
  };
  return at(b) - at(a);
};

/** 時刻 from に置かれ expiry に失効する、容量 capacityGb のバケットの貢献（量・時間）。 */
const lotCredit = (
  bound: CreditBound,
  from: number,
  expiry: number,
  capacityGb: number,
): [number, number] => {
  const end = Math.min(expiry, bound.days);
  if (end <= from) return [0, 0];
  const usage = usageBetween(bound.cumGb, bound.rate, from, end);
  const span = demandDaysBetween(bound, from, end);
  if (!Number.isFinite(capacityGb)) return [usage, span];
  const minRate = bound.minRateFrom[
    Math.min(bound.days, Math.max(0, Math.floor(from)))
  ] as number;
  const byCapacity =
    minRate > CAPACITY_EPSILON_GB
      ? capacityGb / minRate
      : Number.POSITIVE_INFINITY;
  return [Math.min(capacityGb, usage), Math.min(byCapacity, span)];
};

/** 期間ごとの選び方の候補：代金と、量・時間の貢献。 */
type Item = { cost: number; gb: number; time: number };

const buildTable = (
  itemsByGroup: readonly Item[][],
  pick: (item: Item) => number,
  step: number,
  cells: number,
): Table => {
  const groups = itemsByGroup.length;
  const k: Float64Array[] = new Array(groups + 1);
  const last = new Float64Array(cells + 1).fill(Number.POSITIVE_INFINITY);
  last[0] = 0;
  k[groups] = last;
  for (let j = groups - 1; j >= 0; j--) {
    const next = k[j + 1] as Float64Array;
    const current = Float64Array.from(next);
    for (const item of itemsByGroup[j] ?? []) {
      // 貢献は刻みに切り上げる（多めに見積もる）。
      const units = Math.ceil(pick(item) / step - 1e-9);
      if (units <= 0) {
        // 貢献のない選び方は「吸収」より得にならない。
        continue;
      }
      for (let y = 0; y <= cells; y++) {
        const value = item.cost + (next[Math.max(0, y - units)] as number);
        if (value < (current[y] as number)) current[y] = value;
      }
    }
    k[j] = current;
  }
  return { step, cells, k };
};

export const createCreditBound = (
  profile: UsageProfile,
  groups: readonly SpikeGroup[],
  options: readonly SpikeOption[][],
  toppings: readonly RollingTopping[],
): CreditBound => {
  const days = profile.days;
  const rate = new Float64Array(days);
  for (const segment of profile.segments) {
    for (let d = segment.from; d < segment.to && d < days; d++)
      rate[d] = segment.rate;
  }
  const cumGb = new Float64Array(days + 1);
  const cumDays = new Float64Array(days + 1);
  for (let d = 0; d < days; d++) {
    const r = rate[d] as number;
    cumGb[d + 1] = (cumGb[d] as number) + r;
    cumDays[d + 1] = (cumDays[d] as number) + (r > CAPACITY_EPSILON_GB ? 1 : 0);
  }
  const minRateFrom = new Float64Array(days + 1).fill(Number.POSITIVE_INFINITY);
  for (let d = days - 1; d >= 0; d--) {
    const r = rate[d] as number;
    minRateFrom[d] = Math.min(
      minRateFrom[d + 1] as number,
      r > CAPACITY_EPSILON_GB ? r : Number.POSITIVE_INFINITY,
    );
  }
  const partial: CreditBound = {
    days,
    cumGb,
    cumDays,
    minRateFrom,
    rate,
    gb: { step: 1, cells: 0, k: [] },
    time: { step: DAY_STEP, cells: 0, k: [] },
  };

  // 使い放題を1日あたりいくらで買えるか（最安値）と、期間の後に続けて覆える日数。
  let unlimitedPerDay = Number.POSITIVE_INFINITY;
  let unlimitedSpill = 0;
  for (const topping of toppings) {
    if (Number.isFinite(topping.capacityGb)) continue;
    unlimitedPerDay = Math.min(
      unlimitedPerDay,
      topping.price / topping.period.days,
    );
    unlimitedSpill = Math.max(unlimitedSpill, topping.period.days - 1);
  }

  const itemsByGroup: Item[][] = groups.map((group, g) => {
    const items: Item[] = [];
    let hasUnlimited = false;
    for (const option of options[g] ?? []) {
      if (option.kind === "absorb") continue;
      if (option.kind === "unlimited") {
        hasUnlimited = true;
        continue;
      }
      let cost = 0;
      let gb = 0;
      let time = 0;
      for (const injection of option.injections) {
        const count = injection.count ?? 1;
        cost += injection.price * count;
        const [g1, t1] = lotCredit(
          partial,
          injection.day,
          injection.expiryDay,
          injection.capacityGb * count,
        );
        gb += g1;
        time += t1;
      }
      items.push({ cost, gb, time });
    }
    if (hasUnlimited && Number.isFinite(unlimitedPerDay)) {
      // 跳ねた日と、その後に続けて覆える日のうち使用量の多い日から k 日（1日あたりの最安値で買う）。
      const usages: number[] = [];
      const last = Math.min(days - 1, group.to + unlimitedSpill);
      for (let d = group.from; d <= last; d++) {
        const r = rate[d] as number;
        if (r > CAPACITY_EPSILON_GB) usages.push(r);
      }
      usages.sort((a, b) => b - a);
      let gb = 0;
      usages.forEach((usage, i) => {
        gb += usage;
        items.push({ cost: unlimitedPerDay * (i + 1), gb, time: i + 1 });
      });
    }
    return items;
  });

  const totalGb = cumGb[days] as number;
  const gbStep = Math.max(totalGb / GB_CELLS, 1e-6);
  partial.gb = buildTable(itemsByGroup, (item) => item.gb, gbStep, GB_CELLS);
  const timeCells = Math.ceil((cumDays[days] as number) / DAY_STEP);
  partial.time = buildTable(
    itemsByGroup,
    (item) => item.time,
    DAY_STEP,
    timeCells,
  );
  return partial;
};

/** 時刻 from 以降の、手持ちと予定購入の貢献（量・時間）。 */
const heldCredit = (
  bound: CreditBound,
  state: SimState,
  futureScheduled: readonly ScheduledPurchase[],
  from: number,
): [number, number] => {
  let gb = 0;
  let time = 0;
  for (const lot of state.lots) {
    const [g1, t1] = lotCredit(
      bound,
      from,
      lot.expiry,
      lot.unlimited ? Number.POSITIVE_INFINITY : lot.remaining,
    );
    gb += g1;
    time += t1;
  }
  for (const purchase of futureScheduled) {
    const [g1, t1] = lotCredit(
      bound,
      purchase.day,
      purchase.expiryDay,
      purchase.capacityGb * (purchase.count ?? 1),
    );
    gb += g1;
    time += t1;
  }
  return [gb, time];
};

/** 必要な分 need のうち、後ろの期間で y を得て残りを1本 per の F で賄うときの最小の代金。 */
const minOver = (
  table: Table,
  j: number,
  need: number,
  per: number,
  price: number,
): number => {
  const k = table.k[j];
  if (!k) return 0;
  if (need <= CAPACITY_EPSILON_GB) return 0;
  let best = Number.POSITIVE_INFINITY;
  for (let y = 0; y <= table.cells; y++) {
    const cost = k[y] as number;
    if (cost >= best) break;
    const rest = need - y * table.step;
    // per が 0（補充なし）なら、残りがある限り賄えない。
    const value =
      rest <= 1e-9
        ? cost
        : per > 0
          ? cost + Math.ceil(rest / per - 1e-9) * price
          : Number.POSITIVE_INFINITY;
    if (value < best) best = value;
    if (rest <= 1e-9) break;
  }
  return best;
};

/**
 * 時刻 from（期間 nextGroup の始め以前の日の始め）以降に、残りの予定購入のほかに最低限かかる代金。
 * fill は元の買い方の補充（なければ null）。
 */
export const creditCostLowerBound = (
  bound: CreditBound,
  state: SimState,
  futureScheduled: readonly ScheduledPurchase[],
  from: number,
  nextGroup: number,
  fill: RollingTopping | null,
): number => {
  if (from >= bound.days) return 0;
  const [heldGb, heldTime] = heldCredit(bound, state, futureScheduled, from);
  const needGb =
    usageBetween(bound.cumGb, bound.rate, from, bound.days) - heldGb;
  const needTime = demandDaysBetween(bound, from, bound.days) - heldTime;
  if (!fill) {
    const byGb = minOver(bound.gb, nextGroup, needGb, 0, 0);
    const byTime = minOver(bound.time, nextGroup, needTime, 0, 0);
    return Math.max(byGb, byTime);
  }
  const byGb = Number.isFinite(fill.capacityGb)
    ? minOver(bound.gb, nextGroup, needGb, fill.capacityGb, fill.price)
    : 0;
  const byTime = minOver(
    bound.time,
    nextGroup,
    needTime,
    fill.period.days,
    fill.price,
  );
  return Math.max(byGb, byTime);
};
