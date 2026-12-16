/**
 * イベントで普段より多く使う分（跳ね分）だけを、別に買うトッピングで賄う案（自動判定）。
 *
 * 跳ね分を、重なる・隣り合うイベントごとに1つの期間にまとめる。期間ごとの選び方は次のどれかで、
 * 全期間の選び方の組み合わせを365日の実額で比べる。
 * - 吸収：別に買わず、元の買い方のまま使う。
 * - 使い放題：跳ね分が大きい日から k 日を選び、その日の始めに使い放題を置く（有効期間内の日は1本で賄う）。
 * - 専用トッピング：跳ね分だけを回したときに買う日の始めに、そのトッピングを先頭から k 本置く。
 * どれも使用量は書き換えず、追加のバケットとして同じシミュレーションに入れて総額を比べる。
 *
 * 組み合わせは期間を時系列順にたどる分枝限定法で調べる。期間 g の選び方は g より前の購入に
 * 影響しないので、途中までのシミュレーションの状態を引き継ぐ。購入の代金は増える一方なので、
 * 「途中までの代金＋残りにかかる代金の下限」がそれまでの最安を超えた枝はその先を調べない。
 * 別の選び方で同じ状態（手持ちのバケットと、次の期間にかかる使い放題）に着いた枝は、この先の
 * 購入がすべて同じになるので、順位表との重複を考慮しても上位になれない経路を省く。
 * 調べるのは上の候補の組み合わせで、それ以外の置き方（任意の日の組み合わせなど）は調べない。
 */

import {
  COMBO_DEDICATED_DENSE_COUNT,
  COMBO_UNLIMITED_DENSE_DAYS,
  REACHED_STATE_LIMIT,
} from "../consts/model";
import { type CarryBound, createCarryBound } from "./carryBound";
import { type ComboBound, futureCostLowerBound } from "./comboBound";
import { type CreditBound, creditCostLowerBound } from "./creditBound";
import type { BuiltDaily } from "./events";
import {
  add,
  compare,
  type Exact,
  keyOf,
  mul,
  quotient,
  sub,
  units,
  valueOfExact,
} from "./exact";
import {
  advanceSim,
  cloneSimState,
  finishSim,
  initialSimState,
  profileOfDaily,
  type ScheduledPurchase,
  type SimPurchase,
  type SimResult,
  type SimState,
  scheduledOf,
  simulate,
  type UsageProfile,
  type UsageSegment,
} from "./simulate";
import {
  compareRankKeys,
  isRolling,
  isUnlimited,
  type LiteralEvaluation,
  type RankKey,
} from "./strategies";
import type { PlanContext, RollingTopping } from "./types";

export type SpikeGroup = {
  /** 集計期間の何日目から何日目まで（両端を含む）。 */
  from: number;
  to: number;
  /** 各日の跳ね分（GB）。exact.daily を数値にしたもので、表示と見積もりに使う。 */
  excess: number[];
  /** 各日の跳ね分の厳密な値（1 GB を scale 単位とする）。跳ねた日とその大きさの順はこちらで決める。 */
  exact: { scale: number; daily: Exact[] };
  /** 跳ねた日（跳ね分が 0 より大きい日）。集計期間の何日目か、昇順。 */
  spikeDays: number[];
  daysWithExcess: number;
  totalExcessGb: number;
};

export const spikeGroupsOf = (built: BuiltDaily): SpikeGroup[] => {
  const intervals: [number, number][] = [];
  for (const { coverage } of built.applied) {
    if (coverage.fromIndex === null || coverage.toIndex === null) continue;
    intervals.push([coverage.fromIndex, coverage.toIndex]);
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of intervals) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  const { scale, normal, daily } = built.exact;
  const groups: SpikeGroup[] = [];
  for (const [from, to] of merged) {
    const excess: number[] = [];
    const exact = { scale, daily: [] as Exact[] };
    const spikeDays: number[] = [];
    let total: Exact = 0;
    for (let d = from; d <= to; d++) {
      // 跳ねた日かどうかは、浮動小数の差や誤差の幅ではなく、厳密な日量の差の符号で決める。
      const delta = sub(daily[d] as Exact, normal);
      if (compare(delta, 0) > 0) {
        exact.daily.push(delta);
        excess.push(valueOfExact(delta) / scale);
        spikeDays.push(d);
        total = add(total, delta);
      } else {
        exact.daily.push(0);
        excess.push(0);
      }
    }
    if (spikeDays.length > 0) {
      groups.push({
        from,
        to,
        excess,
        exact,
        spikeDays,
        daysWithExcess: spikeDays.length,
        totalExcessGb: valueOfExact(total) / scale,
      });
    }
  }
  return groups;
};

/** 期間ごとの選び方。 */
export type SpikeOption =
  | { kind: "absorb" }
  /** days の各日（集計期間の何日目か、昇順）に使い放題を置く。有効期間内の日は前の1本で賄う。 */
  | {
      kind: "unlimited";
      topping: RollingTopping;
      days: number[];
      /** 跳ねた日すべてに置くか。 */
      full: boolean;
    }
  | {
      kind: "bucket";
      topping: RollingTopping;
      injections: ScheduledPurchase[];
      /** 跳ね分を賄う本数すべてか。 */
      full: boolean;
    };

export type ComboPurchase = { day: number; count: number };

type MethodRange = { from: number; to: number; excessGb: number };

/** 期間に別のバケットを置いた選び方。 */
export type DedicatedMethod = MethodRange & {
  kind: "unlimited" | "bucket";
  topping: RollingTopping;
  purchases: ComboPurchase[];
  count: number;
  cost: number;
  /** 跳ねた日のうち一部だけに置いたか（残りは元の買い方で吸収）。 */
  partial: boolean;
};

export type ComboMethod =
  /** 通常の買い方で吸収。 */
  | (MethodRange & { kind: "absorb" })
  /** 前の期間に置いた使い放題の有効期間内。 */
  | (MethodRange & { kind: "covered" })
  | DedicatedMethod;

export type SpikeCombo = {
  base: LiteralEvaluation;
  /** 別に買うバケット込みの総額（プライム単独の年会費を含む）。 */
  cost: number;
  /** 別に買ったバケットの代金。 */
  dedicatedCost: number;
  buys: number;
  boughtGb: number;
  wasteGb: number;
  /** 集計の終わりに残り、翌年に持ち越す分の見積もり額。 */
  carryOverValue: number;
  /** 順位の最後のタイブレーク。元の買い方の直後に並ぶ。 */
  order: number;
  methods: ComboMethod[];
  /** 期間ごとに選んだ候補の番号（options の添字）。改善の出発点に使う。 */
  choice: number[];
};

export const comboRankKey = (combo: SpikeCombo): RankKey => ({
  cost: combo.cost,
  buys: combo.buys,
  boughtGb: combo.boughtGb,
  order: combo.order,
});

/** 記録した購入（まとめ買いを含む）を、購入日ごとの本数にする。 */
const countsByDay = (
  purchases: readonly SimPurchase[],
  offset: number,
): Map<number, number> => {
  const counts = new Map<number, number>();
  const add = (day: number, count: number) => {
    if (count > 0) counts.set(day, (counts.get(day) ?? 0) + count);
  };
  for (const purchase of purchases) {
    const at = purchase.exactAt ?? purchase.at;
    const interval = purchase.exactInterval ?? purchase.interval;
    let day = quotient(at, 1);
    if (purchase.count <= 1 || interval === 0) {
      add(offset + day, purchase.count);
      continue;
    }
    // 日の終わりより前に始まった本数を、端数の購入時刻から厳密に数える。
    let first = 0;
    while (first < purchase.count) {
      const duration = sub(day + 1, at);
      const q = quotient(duration, interval);
      const end = Math.min(
        purchase.count,
        compare(mul(q, interval), duration) < 0 ? q + 1 : q,
      );
      add(offset + day, end - first);
      first = end;
      day++;
    }
  }
  return counts;
};

/** 跳ね分だけを回し、そのトッピングを買う日の始めに置く（全本数）。 */
const dedicatedInjections = (
  group: SpikeGroup,
  topping: RollingTopping,
): ScheduledPurchase[] => {
  const sim = simulate(
    profileOfDaily(group.excess, group.exact),
    { scheduled: [], fill: topping },
    { record: true },
  );
  return [...countsByDay(sim.purchases, group.from)]
    .sort((a, b) => a[0] - b[0])
    .map(([day, count]) =>
      scheduledOf(topping, day, day + topping.period.days, count),
    );
};

/** 先頭から k 本だけ残す。 */
const prefixInjections = (
  injections: readonly ScheduledPurchase[],
  k: number,
): ScheduledPurchase[] => {
  const kept: ScheduledPurchase[] = [];
  let left = k;
  for (const injection of injections) {
    if (left <= 0) break;
    const count = Math.min(injection.count ?? 1, left);
    kept.push({ ...injection, count });
    left -= count;
  }
  return kept;
};

const countOf = (injections: readonly ScheduledPurchase[]) =>
  injections.reduce((sum, p) => sum + (p.count ?? 1), 0);

const costOf = (injections: readonly ScheduledPurchase[]) =>
  injections.reduce((sum, p) => sum + p.price * (p.count ?? 1), 0);

/** 1〜n のうち候補にする数。dense までは1つずつ、その先は約 growth 倍ずつで、n は必ず含む。 */
export const candidateCounts = (
  n: number,
  dense: number,
  growth: number,
): number[] => {
  const counts: number[] = [];
  for (let k = 1; k <= Math.min(n, dense); k++) counts.push(k);
  let k = dense;
  while (k < n) {
    k = Math.max(k + 1, Math.ceil(k * growth));
    counts.push(Math.min(k, n));
  }
  return counts;
};

/**
 * 期間ごとの選び方の候補（吸収・各トッピング）。元の買い方によらないので1回だけ作る。
 * 使い放題の k が違っても実際に買う日が同じになることがあるが、それは前の期間の使い放題の
 * 期限しだいで変わるので、ここでは除かず、期間を調べるときに実際の購入で同じものを除く。
 */
export const spikeOptionsOf = (
  groups: readonly SpikeGroup[],
  ctx: PlanContext,
): SpikeOption[][] => {
  const rolling = ctx.toppings.filter(isRolling);
  return groups.map((group) => {
    // 跳ね分が大きい順（同じなら早い日から）。数学的に同じ跳ね分が浮動小数の末尾で前後しないよう、
    // 厳密な値で比べる。
    const ranked = group.spikeDays
      .map((day) => ({
        day,
        value: group.exact.daily[day - group.from] as Exact,
      }))
      .sort((a, b) => compare(b.value, a.value) || a.day - b.day);
    const options: SpikeOption[] = [{ kind: "absorb" }];
    for (const topping of rolling) {
      if (isUnlimited(topping)) {
        for (const k of candidateCounts(
          ranked.length,
          COMBO_UNLIMITED_DENSE_DAYS,
          1.25,
        )) {
          const days = ranked
            .slice(0, k)
            .map(({ day }) => day)
            .sort((a, b) => a - b);
          options.push({
            kind: "unlimited",
            topping,
            days,
            full: k === ranked.length,
          });
        }
        continue;
      }
      const all = dedicatedInjections(group, topping);
      const total = countOf(all);
      for (const k of candidateCounts(
        total,
        COMBO_DEDICATED_DENSE_COUNT,
        1.5,
      )) {
        options.push({
          kind: "bucket",
          topping,
          injections: prefixInjections(all, k),
          full: k === total,
        });
      }
    }
    return options;
  });
};

/** すべての元の買い方で共有する探索の状態。 */
export type ComboSearch = {
  /** これより高い（円単位）案は順位表に入らないので探さない。 */
  maxCost: number;
  /** ここまでに見つけた最安の案。 */
  incumbent: RankKey | null;
  /** 貪欲に最初の案を作るときだけ使う。 */
  diveRemaining: number;
  nodesUsed: number;
  carry?: CarryBound;
  bound: ComboBound;
  /** 元の買い方ごとの下限（補充の本数から見積もる）。 */
  credit: CreditBound | null;
  /**
   * 順位表に既にある買い方と同じ中身（円で丸めた金額・回数・量が同じ）の案。別の行として出さないので、
   * 最安の案に採らず、その次に安い案を探す。
   */
  excluded: readonly RankKey[];
  /**
   * 全探索1回あたりの回数の上限（下見用）。達したら interrupted を立てて、その元の買い方の探索を
   * 途中でやめる。途中でやめた元の買い方は、呼び出し側が調べ直す。
   */
  visitLimit?: number;
  interrupted?: boolean;
  /**
   * 全探索1回の進み具合（0〜1）を受け取る。木の根を1とし、各節の割り当てを子の数で等分して、
   * 調べ終えた（または枝刈りした）節の割り当てを足していく。時間に比例はしないが、減ることはない。
   */
  onProgress?: (done: number) => void;
};

export const createComboSearch = (
  maxCost: number,
  bound: ComboBound,
  excluded: readonly RankKey[] = [],
  credit: CreditBound | null = null,
): ComboSearch => ({
  maxCost,
  incumbent: null,
  diveRemaining: 0,
  nodesUsed: 0,
  bound,
  credit,
  excluded,
});

/** 円で丸めた金額・購入回数・購入量が同じか（並べたときに見分けられない案か）。 */
export const samePurchasesAs = (a: RankKey, b: RankKey) =>
  Math.round(a.cost) === Math.round(b.cost) &&
  Math.abs(a.buys - b.buys) < 1e-6 &&
  Math.abs(a.boughtGb - b.boughtGb) < 1e-6;

type GroupPlan = {
  injections: ScheduledPurchase[];
  covered: boolean;
  /** 跳ねた日のうち、前の期間の使い放題とこの期間に置くバケットで賄わない日が残るか。 */
  partial: boolean;
};

/**
 * 期間の選び方で置くバケット。使い放題は、前の期間に置いた使い放題の有効期間内の日には置かない。
 * covered は、その期間の跳ねた日がすべて前の期間の使い放題で覆われているか。
 */
const isCoveredBy = (group: SpikeGroup, coveredUntil: number) =>
  (group.spikeDays[group.spikeDays.length - 1] as number) < coveredUntil;

const planOf = (
  group: SpikeGroup,
  option: SpikeOption,
  coveredUntil: number,
): GroupPlan & { coveredUntil: number } => {
  const covered = isCoveredBy(group, coveredUntil);
  if (option.kind === "bucket") {
    return {
      injections: option.injections,
      covered,
      partial: !option.full,
      coveredUntil,
    };
  }
  if (option.kind === "absorb") {
    return { injections: [], covered, partial: false, coveredUntil };
  }
  const validity = option.topping.period.days;
  const injections: ScheduledPurchase[] = [];
  let until = coveredUntil;
  for (const day of option.days) {
    if (day < until) continue;
    injections.push(scheduledOf(option.topping, day, day + validity));
    until = Math.max(until, day + validity);
  }
  // 置いた使い放題の有効期間に入らない跳ねた日が残れば、一部だけ別に買う案。
  const partial = group.spikeDays.some(
    (day) =>
      day >= coveredUntil &&
      !injections.some((p) => p.day <= day && day < p.expiryDay),
  );
  return { injections, covered, partial, coveredUntil: until };
};

/**
 * 代金・回数・量がすべて同じか（同じ先を足すと、除かれるかどうかも同じになる）。
 * 容量は0.01GB単位なので、量は0.01GB単位で比べる（足し算の誤差で別の経路とみなさない）。
 */
const sameTotals = (a: RankKey, b: RankKey) =>
  a.cost === b.cost &&
  a.buys === b.buys &&
  Math.round(a.boughtGb * 100) === Math.round(b.boughtGb * 100);

/** 期間に置く購入が同じ選び方を見分ける署名（次の期間にかかる使い放題の期限を含む）。 */
const planSignature = (
  plan: GroupPlan & { coveredUntil: number },
  end: number,
) =>
  `${plan.coveredUntil > end ? plan.coveredUntil : ""}|${plan.injections
    .map((p) => `${p.toppingId}@${p.day}x${p.count ?? 1}`)
    .join(",")}`;

/** 時刻 0 から x までの使用量（GB）を返す関数を作る。 */
const cumulativeUsageOf = (profile: UsageProfile) => {
  const { segments } = profile;
  const sums = [0];
  for (const segment of segments) {
    sums.push(
      (sums[sums.length - 1] as number) +
        segment.rate * (segment.to - segment.from),
    );
  }
  return (x: number) => {
    const time = Math.min(Math.max(x, 0), profile.days);
    let lo = 0;
    let hi = segments.length;
    // time を含む区間（from <= time の最後の区間）を二分探索で探す。
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if ((segments[mid] as UsageSegment).from <= time) lo = mid;
      else hi = mid;
    }
    const segment = segments[lo];
    if (!segment) return 0;
    return (
      (sums[lo] as number) +
      segment.rate * (Math.min(time, segment.to) - segment.from)
    );
  };
};

// 整数日までの累積需要。端数の期限は翌日の始めまで含めて余裕を判定する。
const totals = new WeakMap<UsageProfile, Exact[]>();
const demandOf = (profile: UsageProfile) => {
  const cached = totals.get(profile);
  if (cached) return cached;
  const values: Exact[] = [0];
  profile.segments.forEach((segment, i) => {
    const rate =
      profile.rates?.[i] ?? units(segment.rate, profile.scale ?? 3000);
    for (let day = segment.from; day < segment.to; day++)
      values.push(add(values[day] as Exact, rate));
  });
  totals.set(profile, values);
  return values;
};
/**
 * 期間の終わりのシミュレーションの状態の署名。手持ちのバケット・次の期間にかかる使い放題の期限・
 * 案から除く条件（すべて吸収か、補充を買ったか、不足があるか）が同じなら、この先の購入は同じになる。
 * 残量と期限は丸めずに比べる（丸めると、補充の要否が変わる差まで同じとみなしてしまう）。
 */
const stateSignature = (
  state: SimState,
  coveredUntil: number,
  end: number,
  allAbsorb: boolean,
  demand: Exact[],
) => {
  // 不足のある枝は呼び出し前に除外済み。区間番号で時刻と需要が決まる。
  let key = `${state.segment}:${coveredUntil > end ? coveredUntil : 0}:${allAbsorb ? 1 : 0}${state.result.fillBuys ? 1 : 0}`;
  for (const lot of state.lots) {
    const expiry = lot.deadline as Exact;
    if (compare(expiry, end) <= 0) continue;
    key += `|${keyOf(expiry)}:`;
    if (lot.unlimited) {
      key += "u";
      continue;
    }
    const day = typeof expiry === "number" ? expiry : quotient(expiry, 1) + 1;
    const usable = sub(
      (demand[day] ?? demand[demand.length - 1]) as Exact,
      demand[end] as Exact,
    );
    const ticks = lot.ticks as Exact;
    key += compare(ticks, usable) >= 0 ? "full" : keyOf(ticks);
  }
  return key;
};

// 最後のイベント後に需要の半分以上が残る場合も、年末までを手持ちと追加購入で
// 分担できるか調べる。需要を二分する日を照合点に加える（探索の期間は増やさない）。
const coverageStarts = (
  groups: readonly SpikeGroup[],
  profile: UsageProfile,
) => {
  const starts = groups.map((group) => group.from);
  const demand = demandOf(profile);
  let day = starts[starts.length - 1] as number;
  const total = demand[profile.days] as Exact;
  if (compare(mul(2, demand[day] as Exact), total) >= 0) return starts;
  let end = profile.days;
  while (day < end) {
    const mid = (day + end) >> 1;
    if (compare(mul(2, demand[mid] as Exact), total) < 0) day = mid + 1;
    else end = mid;
  }
  if (day < profile.days) starts.push(day);
  return starts;
};

/**
 * 購入列だけで（補充なしで）年末まで賄える、最初の照合点の番号（g 以上）。照合点 k より前の使用量は
 * 別の手持ちで賄ったとして、k から年末まで不足しなければ「k から賄える」。k より後からも賄える
 * （賄う使用量が減るだけ）ので、二分探索で最小の k を求める。どこからも賄えなければ Infinity。
 */
const coverIndexOf = (
  injections: readonly ScheduledPurchase[],
  g: number,
  starts: number[],
  profile: UsageProfile,
) => {
  if (injections.length === 0) return Number.POSITIVE_INFINITY;
  // 最後の照合点と全購入の失効より後に需要があれば、どの照合点からも年末までは賄えない。
  let last = starts[starts.length - 1] as number;
  for (const purchase of injections) last = Math.max(last, purchase.expiryDay);
  if (last < profile.days) {
    const demand = demandOf(profile);
    if (compare(demand[last] as Exact, demand[profile.days] as Exact) < 0)
      return Number.POSITIVE_INFINITY;
  }
  const coversFrom = (k: number) => {
    const state = initialSimState();
    // ここまでは別の手持ちで賄う仮定。購入列は失効分も含めて再開時に渡す。
    state.t = starts[k] as number;
    advanceSim(
      state,
      profile,
      { scheduled: injections, fill: null },
      profile.days,
    );
    return state.result.shortageGb === 0;
  };
  let hi = starts.length - 1;
  if (!coversFrom(hi)) return Number.POSITIVE_INFINITY;
  let lo = g;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (coversFrom(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
};

/** 先行の使い放題で購入列の先頭が変わる場合も、下限表には全て含める。 */
const carryGroupsOf = (
  groups: readonly SpikeGroup[],
  options: readonly SpikeOption[][],
  profile: UsageProfile,
) => {
  const starts = coverageStarts(groups, profile);
  const expiries = new Set<number>();
  return groups.map((group, g) => {
    const list = options[g] ?? [];
    const choices = list.map((o) => planOf(group, o, group.from).injections);
    // 前の期間で購入し得る使い放題の期限だけを考える。
    // 選ぶ日の先頭が同じなら、それ以降に置く購入列も同じになる。
    for (const o of list) {
      if (o.kind !== "unlimited") continue;
      const firstDays = new Set<number>();
      for (const expiry of expiries) {
        if (expiry <= group.from || expiry > group.to) continue;
        const first = o.days.find((day) => day >= expiry);
        if (first !== undefined && first !== o.days[0]) firstDays.add(first);
      }
      for (const day of firstDays)
        choices.push(planOf(group, o, day).injections);
    }
    for (const o of list) {
      if (o.kind === "unlimited" && o.topping.period.days > 1)
        for (const day of o.days) expiries.add(day + o.topping.period.days);
    }
    return {
      from: group.from,
      choices,
      covers: choices.map((ps) => coverIndexOf(ps, g, starts, profile)),
    };
  });
};

type Variant = {
  c: number;
  plan: ReturnType<typeof planOf>;
  cost: number;
  scheduled: ScheduledPurchase[];
};

// 連続する1日使い放題は、残量の計算では1つの期間として扱える。
// 集計には本数を渡し、表示用の購入日は元の購入列に残す。
const forSimulation = (plan: GroupPlan, end: number) => {
  const ps = plan.injections;
  const first = ps[0];
  if (
    !first ||
    ps.length < 2 ||
    first.day + ps.length > end ||
    !ps.every(
      (p, i) =>
        !Number.isFinite(p.capacityGb) &&
        p.day === first.day + i &&
        p.expiryDay === p.day + 1 &&
        p.price === first.price &&
        (p.count ?? 1) === 1,
    )
  )
    return ps;
  return [{ ...first, count: ps.length, expiryDay: first.day + ps.length }];
};

/** 前の使い放題が切れる日が同じなら、この期間に置く購入列を再利用できる。 */
const variantsOf = (
  group: SpikeGroup,
  list: readonly SpikeOption[],
  coveredUntil: number,
  end: number,
  fixed: ScheduledPurchase[],
) => {
  const candidates = isCoveredBy(group, coveredUntil)
    ? [0]
    : Array.from(list.keys());
  const seen = new Set<string>();
  const variants: Variant[] = [];
  for (const c of candidates) {
    const option = list[c] as SpikeOption;
    const plan = planOf(group, option, coveredUntil);
    if (option.kind === "unlimited") {
      const signature = planSignature(plan, end);
      if (seen.has(signature)) continue;
      seen.add(signature);
    }
    variants.push({
      c,
      plan,
      cost: costOf(plan.injections),
      scheduled: [...fixed, ...forSimulation(plan, end)],
    });
  }
  return variants;
};

/**
 * 同じ状態に至る経路の上位を残し、既に上位がそろっている経路なら true を返す。
 * 状態の数が REACHED_STATE_LIMIT に達したら新しい状態は記録しない（記録済みの状態との照合は続ける）。
 * 記録しない経路も調べるので、結果は変わらない（メモリーを抑えるため）。
 */
const alreadyReached = (
  reached: Map<string, RankKey[]>,
  key: string,
  state: SimState,
  keep: number,
) => {
  const { cost, buys, boughtGb } = state.result;
  const sofar = { cost, buys, boughtGb, order: 0 };
  const kept = reached.get(key);
  if (!kept) {
    if (reached.size < REACHED_STATE_LIMIT) reached.set(key, [sofar]);
    return false;
  }
  if (kept.some((other) => sameTotals(other, sofar))) return true;
  if (
    kept.length >= keep &&
    compareRankKeys(kept[kept.length - 1] as RankKey, sofar) <= 0
  )
    return true;
  kept.push(sofar);
  kept.sort(compareRankKeys);
  if (kept.length > keep) kept.pop();
  return false;
};

export type ComboSearchMode =
  /** 期間ごとに下限が最小の選び方だけをたどる（初期値を早く作るため）。 */
  | "dive"
  /** 分枝限定法で候補の組み合わせを全部調べる。 */
  | "full"
  /** 期間ごとに決めた選び方（path）の1通りだけを調べる。 */
  | { path: readonly number[] };

/**
 * すべての期間で同じトッピングを「跳ねた日すべて／全本数」で置く選び方。トッピングごとに1通り。
 * 初期値を作るのに使う。
 */
export const uniformPathsOf = (
  options: readonly SpikeOption[][],
): number[][] => {
  const ids = new Set<string>();
  for (const list of options) {
    for (const option of list) {
      if (option.kind !== "absorb" && option.full) ids.add(option.topping.id);
    }
  }
  return [...ids].map((id) =>
    options.map((list) =>
      Math.max(
        0,
        list.findIndex(
          (option) =>
            option.kind !== "absorb" && option.full && option.topping.id === id,
        ),
      ),
    ),
  );
};

/** 有効期限と購入日を緩め、購入本数だけで今の最良案を上回れるか調べる。 */
const canImprove = (
  base: LiteralEvaluation,
  profile: UsageProfile,
  options: readonly SpikeOption[][],
  budget: number,
  incumbent: RankKey,
  usageUntil: (t: number) => number,
) => {
  const { scheduled, fill } = base.policy;
  const products = new Set<RollingTopping>();
  if (fill) products.add(fill);
  for (const list of options)
    for (const o of list) if (o.kind !== "absorb") products.add(o.topping);
  const peak = Math.max(...profile.segments.map((s) => s.rate));
  const amount = (t: RollingTopping) =>
    Math.min(t.capacityGb, peak * t.period.days);
  // 購入量は 0.01GB 単位の整数で数える（シミュレーションの購入量と同じ値になり、同量かどうかを
  // 足し算の誤差なしで比べられる）。0.01GB 単位でない容量があれば判定しない。
  const finite = (gb: number) =>
    Number.isFinite(gb) ? Math.round(gb * 100) : 0;
  const items = [...products]
    .map((t) => ({
      price: t.price,
      supply: amount(t),
      gb: finite(t.capacityGb),
    }))
    .sort((a, b) => b.supply / b.price - a.supply / a.price);
  if (items.length > 64 || items.some((x) => x.price < 1)) return true;
  for (const { capacityGb } of [...products, ...scheduled])
    if (Number.isFinite(capacityGb) && finite(capacityGb) / 100 !== capacityGb)
      return true;
  const total = usageUntil(profile.days);
  // 使用量と1本が使える量は浮動小数で見積もる。その誤差（合計の 1e-12 倍に満たない）より
  // 十分大きい幅だけ、必要量を少なく見込む。
  let need = total - 0.0001 - total * 1e-6;
  let cost = base.primeCost,
    buys = 0,
    boughtGb = 0;
  for (const p of scheduled) {
    const n = p.count ?? 1;
    cost += n * p.price;
    buys += n;
    boughtGb += n * finite(p.capacityGb);
    need -= n * Math.min(p.capacityGb, peak * (p.expiryDay - p.day));
  }
  // 予定購入がない元の買い方では、補充が少なくとも1本必要。
  if (!scheduled.length && fill) {
    cost += fill.price;
    buys++;
    boughtGb += finite(fill.capacityGb);
    need -= amount(fill);
  }
  // 本数だけでは絞り込めない場合は、早めに通常の探索に戻す。
  let remaining = 4096;
  const possible = (
    i: number,
    left: number,
    paid: number,
    count: number,
    gb: number,
  ): boolean => {
    if (--remaining < 0) return true;
    if (paid > budget) return false;
    if (left <= 0)
      return (
        compareRankKeys(
          {
            cost: paid,
            buys: count,
            boughtGb: gb / 100,
            order: base.order + 0.5,
          },
          incumbent,
        ) < 0
      );
    const item = items[i];
    if (!item || (budget - paid) * item.supply < left * item.price)
      return false;
    // 供給量あたりの価格が安い順に、今の商品を買う本数を決める。
    for (let n = Math.floor((budget - paid) / item.price); n >= 0; n--) {
      if (
        possible(
          i + 1,
          left - n * item.supply,
          paid + n * item.price,
          count + n,
          gb + n * item.gb,
        )
      )
        return true;
    }
    return false;
  };
  return possible(0, need, cost, buys, boughtGb);
};

// 同じ元の買い方で何通りも下見するので、共通の予定と最初の期間までの状態を再利用する。
const prepareSchedule = (
  base: LiteralEvaluation,
  profile: UsageProfile,
  groups: readonly SpikeGroup[],
  options: readonly SpikeOption[][],
) => {
  const baseScheduled = [...base.policy.scheduled].sort(
    (a, b) => a.day - b.day,
  );
  const ends = groups.map((_, g) => groups[g + 1]?.from ?? profile.days);
  const scheduledIn = (from: number, to: number) =>
    baseScheduled.filter((p) => p.day >= from && p.day < to);
  // 期間 g の終わりより後に残る、元の買い方の予定購入とその代金。
  const futureScheduled = ends.map((end) =>
    baseScheduled.filter((p) => p.day >= end),
  );
  const remainingFixed = futureScheduled.map(costOf);
  const variants = groups.map(() => new Map<number, Variant[]>());
  const fixed = groups.map((group, g) =>
    scheduledIn(group.from, ends[g] as number),
  );
  const fixedCosts = fixed.map(costOf);

  const initial = initialSimState();
  advanceSim(
    initial,
    profile,
    {
      scheduled: scheduledIn(0, (groups[0] as SpikeGroup).from),
      fill: base.policy.fill,
    },
    (groups[0] as SpikeGroup).from,
  );

  return {
    profile,
    groups,
    options,
    baseScheduled,
    ends,
    futureScheduled,
    remainingFixed,
    fixed,
    fixedCosts,
    initial,
    coverageEnds: [...coverageStarts(groups, profile).slice(1), profile.days],
    usageUntil: cumulativeUsageOf(profile),
    variants,
  };
};
const schedules = new WeakMap<
  LiteralEvaluation,
  ReturnType<typeof prepareSchedule>
>();
const scheduleFor = (
  base: LiteralEvaluation,
  profile: UsageProfile,
  groups: readonly SpikeGroup[],
  options: readonly SpikeOption[][],
) => {
  const cached = schedules.get(base);
  if (
    cached &&
    cached.profile === profile &&
    cached.groups === groups &&
    cached.options === options
  )
    return cached;
  const schedule = prepareSchedule(base, profile, groups, options);
  schedules.set(base, schedule);
  return schedule;
};

/**
 * 元の買い方 base に別のバケットを足した案のうち、search.incumbent より上位のものを探す。
 * 見つけたら search.incumbent を更新して返す。元の買い方で吸収するより円単位で安いものだけを採る。
 */
export const spikeComboFor = (
  base: LiteralEvaluation,
  profile: UsageProfile,
  groups: readonly SpikeGroup[],
  options: readonly SpikeOption[][],
  search: ComboSearch,
  mode: ComboSearchMode = "full",
): SpikeCombo | null => {
  const first = groups[0];
  if (!first) return null;
  const fill = base.policy.fill;
  const {
    baseScheduled,
    ends,
    futureScheduled,
    remainingFixed,
    fixed,
    fixedCosts,
    initial,
    usageUntil,
    coverageEnds,
    variants,
  } = scheduleFor(base, profile, groups, options);
  const order = base.order + 0.5;
  const limit = () =>
    Math.min(
      Math.round(base.annualCost) - 1,
      Math.round(search.maxCost),
      search.incumbent
        ? Math.round(search.incumbent.cost)
        : Number.POSITIVE_INFINITY,
    );

  // 全部を調べるときは、期間ごとに着いた状態と、そこまでの代金・回数・量の上位を覚える。
  // 劣る経路の先は、優る経路の先より必ず下位になる。ただし優る経路の先が既にある買い方と同じ中身
  // （excluded）で除かれると、劣る経路の先が次点になりうる。代金は整数・容量は0.01GB単位なので、
  // 同じ先を足したとき1つの除く行に当たる経路は、代金・回数・量が違う経路のうち1本だけ。そこで状態ごとに、
  // 中身の違う上位の経路を「除く行の数＋1」本まで残す（どの先を足しても、除かれない経路が1本は残る）。
  const reached = mode === "full" ? new Map<string, RankKey[]>() : null;
  // 上限を超えた買い方は、ここから先で同じ買い方として除かれることがない。
  const keep =
    1 + search.excluded.filter((key) => Math.round(key.cost) <= limit()).length;
  const demand = demandOf(profile);
  const ceiling = Math.min(
    search.maxCost,
    search.incumbent?.cost ?? Number.POSITIVE_INFINITY,
  );
  if (reached && !search.carry && Number.isFinite(ceiling)) {
    search.carry = createCarryBound(
      carryGroupsOf(groups, options, profile),
      profile,
      Math.ceil(ceiling),
      search.bound.toppings.map((topping) => topping.price),
    );
  }
  const prepare = reached ? search.carry?.(base.policy, limit()) : undefined;
  const startCount = search.nodesUsed;
  // 再帰の中で更新するので、入れ物に持つ。
  const result: {
    found: {
      key: RankKey;
      sim: SimResult;
      choice: number[];
      plans: GroupPlan[];
    } | null;
  } = { found: null };

  const evaluate = (
    next: SimState,
    nextChoice: number[],
    nextPlans: GroupPlan[],
  ) => {
    const sim = finishSim(next, profile);
    // 賄えない組み合わせ、すべて吸収（元の買い方そのもの）、別のバケットだけで1年を賄う
    // 組み合わせ（別の買い方と同じ）は除く。
    if (sim.shortageGb > 0) return;
    if (!nextChoice.some((x) => x !== 0)) return;
    if (baseScheduled.length === 0 && sim.fillBuys === 0) return;
    const key: RankKey = {
      cost: sim.cost + base.primeCost,
      buys: sim.buys,
      boughtGb: sim.boughtGb,
      order,
    };
    if (Math.round(key.cost) > limit()) return;
    if (search.excluded.some((other) => samePurchasesAs(key, other))) {
      return;
    }
    if (search.incumbent && compareRankKeys(key, search.incumbent) >= 0) {
      return;
    }
    search.incumbent = key;
    result.found = { key, sim, choice: nextChoice, plans: nextPlans };
  };

  let checked: RankKey | null = null;
  let exhausted = false;
  // 進み具合の報告（全探索のときだけ）。報告は一定回数ごとに間引く。
  let done = 0;
  let ticks = 0;
  const report = reached ? search.onProgress : undefined;
  const finish = (share: number) => {
    done += share;
    if (report && (++ticks & 255) === 0) report(Math.min(done, 1));
  };
  const visit = (
    g: number,
    state: SimState,
    coveredUntil: number,
    choice: number[],
    plans: GroupPlan[],
    share: number,
  ) => {
    // 子に割り当てを配らずに終えた（枝刈りした・子がなかった）ときは、この節の割り当てをすべて終えたとする。
    if (!explore(g, state, coveredUntil, choice, plans, share)) finish(share);
  };
  /** 子に割り当てを配ったら true。 */
  const explore = (
    g: number,
    state: SimState,
    coveredUntil: number,
    choice: number[],
    plans: GroupPlan[],
    share: number,
  ): boolean => {
    if (reached && search.incumbent && checked !== search.incumbent) {
      checked = search.incumbent;
      exhausted = !canImprove(
        base,
        profile,
        options,
        limit(),
        checked,
        usageUntil,
      );
    }
    if (exhausted) return false;
    const group = groups[g] as SpikeGroup;
    const list = options[g] ?? [];
    const end = ends[g] as number;
    const isLast = g + 1 >= groups.length;
    // シミュレーションしなくても分かる下限：ここまでの代金＋置くバケットの代金＋残りの予定購入。
    const fixedAfter = (remainingFixed[g] ?? 0) + base.primeCost;
    // 期間 g の選び方ごとに次の期間の始めまで進め、下限の小さい順に調べる（安い案を早く見つけるため）。
    const children: {
      c: number;
      plan: ReturnType<typeof planOf>;
      next: SimState;
      lowerBound: number;
    }[] = [];
    const money =
      limit() - state.result.cost - fixedAfter - (fixedCosts[g] ?? 0);
    if (money < 0) return false;
    // 元の買い方に予定購入がなく、まだ補充を買っていないとき：手持ちだけで年末まで一度も空に
    // ならないなら、この先に何を置いても補充は起きない（置いたバケットは手持ちの減りを遅らせるだけ）。
    // 補充のない組み合わせは下で除くので、この先は調べない。
    // 年末まではもたなくても、手持ちだけで照合点 reach までもつなら、「reach から年末までを
    // それだけで賄える購入列」をこの先のどこに置いても、やはり補充は起きない（手持ちが reach まで、
    // その購入列がその後を賄う割り当てがあり、期限の早い順に使う消費は割り当てがあれば不足しない）。
    // そういう購入列を除いた下限表で調べるために、reach を求める。
    let reach = -1;
    if (reached && baseScheduled.length === 0 && state.result.fillBuys === 0) {
      reach = g;
      if (state.lots.length > 0) {
        const probe = cloneSimState(state);
        const none = { scheduled: [], fill: null };
        while (reach < coverageEnds.length) {
          advanceSim(probe, profile, none, coverageEnds[reach] as number);
          if (probe.result.shortageGb !== 0) break;
          reach++;
        }
        if (reach >= coverageEnds.length) return false;
      }
    }
    const visits = search.nodesUsed - startCount;
    const affordable = prepare?.(g, state, money, visits, reach);
    if (affordable === false) return false;
    const cache = variants[g] as Map<number, Variant[]>;
    const stamp = Math.max(group.from, coveredUntil);
    let plansHere = cache.get(stamp);
    if (!plansHere) {
      plansHere = variantsOf(group, list, coveredUntil, end, fixed[g] ?? []);
      cache.set(stamp, plansHere);
    }
    for (const { c, plan, cost, scheduled } of plansHere) {
      if (cost > money) continue;
      // 先行の使い放題で購入日が変わると、候補番号だけでは貢献を引けない。
      if (
        affordable &&
        coveredUntil <= group.from &&
        !affordable(c, money - cost)
      )
        continue;
      if (
        reached &&
        search.visitLimit !== undefined &&
        search.nodesUsed - startCount >= search.visitLimit
      ) {
        search.interrupted = true;
        break;
      }
      if (mode === "dive") {
        if (search.diveRemaining <= 0) break;
        search.diveRemaining--;
      }
      if (reached) search.nodesUsed++;
      const next = cloneSimState(state);
      advanceSim(
        next,
        profile,
        {
          scheduled,
          fill,
        },
        end,
      );
      if (next.result.shortageGb > 0) continue;
      const paid = next.result.cost + fixedAfter;
      if (Math.round(paid) > limit()) continue;
      // 線形計画と補充本数の見積もりは探索順に使う。誤差で同額の枝を捨てない。
      const estimate = mode === "dive" || (mode === "full" && visits < 9000);
      let lowerBound = paid;
      if (estimate)
        lowerBound += futureCostLowerBound(
          search.bound,
          next,
          futureScheduled[g] ?? [],
          end,
        );
      if (mode === "dive" && search.credit) {
        lowerBound = Math.max(
          lowerBound,
          paid +
            creditCostLowerBound(
              search.credit,
              next,
              futureScheduled[g] ?? [],
              end,
              g + 1,
              fill,
            ),
        );
      }
      if (reached && !isLast) {
        // 期間の番号を含める（違う時点の状態は、手持ちが同じでもこの先が違う）。
        const key = `${g}|${stateSignature(
          next,
          plan.coveredUntil,
          end,
          c === 0 && choice.every((x) => x === 0),
          demand,
        )}`;
        if (alreadyReached(reached, key, next, keep)) continue;
      }
      children.push({ c, plan, next, lowerBound });
    }
    if (children.length === 0) return false;
    children.sort((a, b) => a.lowerBound - b.lowerBound || a.c - b.c);
    const part = share / children.length;
    for (const { c, plan, next } of children) {
      if (search.interrupted) break;
      if (Math.round(next.result.cost + fixedAfter) > limit()) {
        finish(part);
        continue;
      }
      const nextChoice = [...choice, c];
      const nextPlans = [
        ...plans,
        {
          injections: plan.injections,
          covered: plan.covered,
          partial: plan.partial,
        },
      ];
      if (!isLast) {
        visit(g + 1, next, plan.coveredUntil, nextChoice, nextPlans, part);
        // 貪欲にたどるときは、下限が最小の選び方だけを調べる。
        if (mode === "dive") return true;
        continue;
      }
      evaluate(next, nextChoice, nextPlans);
      finish(part);
    }
    return true;
  };

  const start = typeof mode === "object" ? cloneSimState(initial) : initial;
  if (typeof mode === "object") {
    // 経路指定の下見には分岐がない。同じ状態を進め、区間ごとの複製と候補表の生成を省く。
    let coveredUntil = Number.NEGATIVE_INFINITY;
    const choice: number[] = [];
    const plans: GroupPlan[] = [];
    for (const [g, group] of groups.entries()) {
      const c = isCoveredBy(group, coveredUntil) ? 0 : (mode.path[g] ?? 0);
      const plan = planOf(group, options[g]?.[c] as SpikeOption, coveredUntil);
      const after = (remainingFixed[g] ?? 0) + base.primeCost;
      if (
        start.result.cost +
          after +
          (fixedCosts[g] ?? 0) +
          costOf(plan.injections) >
        limit()
      )
        return null;
      const end = ends[g] as number;
      const extra = forSimulation(plan, end);
      const scheduled = fixed[g]?.length
        ? [...(fixed[g] as ScheduledPurchase[]), ...extra]
        : extra;
      advanceSim(start, profile, { scheduled, fill }, end);
      if (start.result.shortageGb > 0 || start.result.cost + after > limit())
        return null;
      choice.push(c);
      plans.push(plan);
      coveredUntil = plan.coveredUntil;
    }
    evaluate(start, choice, plans);
  } else {
    visit(0, start, Number.NEGATIVE_INFINITY, [], [], 1);
    if (report && !search.interrupted) report(1);
  }
  const best = result.found;
  if (!best) return null;

  const methods: ComboMethod[] = groups.map((group, g) => {
    const option = options[g]?.[best.choice[g] as number] as SpikeOption;
    const plan = best.plans[g];
    const range = {
      from: group.from,
      to: group.to,
      excessGb: group.totalExcessGb,
    };
    if (option.kind === "absorb" || !plan || plan.injections.length === 0) {
      return plan?.covered
        ? { kind: "covered", ...range }
        : { kind: "absorb", ...range };
    }
    return {
      kind: option.kind,
      ...range,
      topping: option.topping,
      purchases: plan.injections.map((p) => ({
        day: p.day,
        count: p.count ?? 1,
      })),
      count: countOf(plan.injections),
      cost: costOf(plan.injections),
      partial: plan.partial,
    };
  });

  return {
    base,
    cost: best.key.cost,
    dedicatedCost: costOf(best.plans.flatMap((plan) => plan.injections)),
    buys: best.sim.buys,
    boughtGb: best.sim.boughtGb,
    wasteGb: best.sim.wasteGb,
    carryOverValue: best.sim.carryOverValue,
    order,
    methods,
    choice: best.choice,
  };
};

/**
 * 見つけた案から、1期間ずつ選び方を入れ替えて安くなる限り改善する（局所探索）。
 * 分枝限定法の前に初期値を下げ、枝刈りを効きやすくするために使う。
 */
export const improveCombo = (
  combo: SpikeCombo,
  profile: UsageProfile,
  groups: readonly SpikeGroup[],
  options: readonly SpikeOption[][],
  search: ComboSearch,
  passes: number,
): SpikeCombo => {
  let current = combo;
  for (let pass = 0; pass < passes; pass++) {
    let improved = false;
    for (let g = 0; g < groups.length; g++) {
      const list = options[g] ?? [];
      for (let c = 0; c < list.length; c++) {
        if (c === current.choice[g]) continue;
        const path = current.choice.map((x, i) => (i === g ? c : x));

        const next = spikeComboFor(
          current.base,
          profile,
          groups,
          options,
          search,
          { path },
        );
        if (next) {
          current = next;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return current;
};
