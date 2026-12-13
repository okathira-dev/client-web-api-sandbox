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
 * 購入がすべて同じになるので、そこまでの代金・回数・量が劣る方を調べない。
 * 調べるのは上の候補の組み合わせで、それ以外の置き方（任意の日の組み合わせなど）は調べない。
 */

import {
  CAPACITY_EPSILON_GB,
  COMBO_DEDICATED_DENSE_COUNT,
  COMBO_UNLIMITED_DENSE_DAYS,
} from "../consts/model";
import { type ComboBound, futureCostLowerBound } from "./comboBound";
import type { BuiltDaily } from "./events";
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
  /** 各日の跳ね分（GB）。 */
  excess: number[];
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
  const groups: SpikeGroup[] = [];
  for (const [from, to] of merged) {
    const excess: number[] = [];
    let daysWithExcess = 0;
    let totalExcessGb = 0;
    for (let d = from; d <= to; d++) {
      const value = Math.max(0, (built.daily[d] ?? 0) - built.normalDailyGb);
      excess.push(value);
      if (value > CAPACITY_EPSILON_GB) {
        daysWithExcess += 1;
        totalExcessGb += value;
      }
    }
    if (daysWithExcess > 0) {
      groups.push({ from, to, excess, daysWithExcess, totalExcessGb });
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
    if (purchase.count <= 1 || purchase.interval <= 0) {
      add(offset + Math.floor(purchase.at + 1e-9), purchase.count);
      continue;
    }
    // i 本目は at + i × interval に買う。日ごとの本数を区間で数える。
    const last = purchase.at + (purchase.count - 1) * purchase.interval;
    for (
      let day = Math.floor(purchase.at + 1e-9);
      day <= Math.floor(last + 1e-9);
      day++
    ) {
      const first = Math.max(
        0,
        Math.ceil((day - purchase.at) / purchase.interval - 1e-9),
      );
      const end = Math.min(
        purchase.count,
        Math.ceil((day + 1 - purchase.at) / purchase.interval - 1e-9),
      );
      add(offset + day, end - first);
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
    profileOfDaily(group.excess),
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
    // 跳ね分が大きい順（同じなら早い日から）。
    const ranked = group.excess
      .map((value, i) => ({ day: group.from + i, value }))
      .filter(({ value }) => value > CAPACITY_EPSILON_GB)
      .sort((a, b) => b.value - a.value || a.day - b.day);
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
  /** シミュレーションを進められる残りの回数（呼び出し側が元の買い方ごとに割り当てる）。 */
  budget: number;
  /** 回数の上限に達して、調べきれなかった組み合わせがあるか。 */
  truncated: boolean;
  bound: ComboBound;
  /**
   * 順位表に既にある買い方と同じ中身（円で丸めた金額・回数・量が同じ）の案。別の行として出さないので、
   * 最安の案に採らず、その次に安い案を探す。
   */
  excluded: readonly RankKey[];
};

export const createComboSearch = (
  maxCost: number,
  bound: ComboBound,
  excluded: readonly RankKey[] = [],
): ComboSearch => ({
  maxCost,
  incumbent: null,
  budget: 0,
  truncated: false,
  bound,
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
  group.excess.every(
    (value, i) => value <= CAPACITY_EPSILON_GB || group.from + i < coveredUntil,
  );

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
  const partial = group.excess.some((value, i) => {
    const day = group.from + i;
    return (
      value > CAPACITY_EPSILON_GB &&
      day >= coveredUntil &&
      !injections.some((p) => p.day <= day && day < p.expiryDay)
    );
  });
  return { injections, covered, partial, coveredUntil: until };
};

/**
 * 同じ状態から先は同じ代金・回数・量が足されるので、a まで来た経路の方が b より最後まで下位にならないか。
 * 順位は円で丸めて比べるため、1円以上安いか、金額が同じで回数・量で勝つか、どれも劣らないときだけ認める。
 */
const dominates = (a: RankKey, b: RankKey) => {
  const buys = a.buys - b.buys;
  const gb = a.boughtGb - b.boughtGb;
  if (a.cost <= b.cost - 1 + 1e-9) return true;
  if (Math.abs(a.cost - b.cost) < 1e-9) {
    if (buys < -1e-6) return true;
    if (Math.abs(buys) <= 1e-6) return gb >= -1e-6;
  }
  return a.cost <= b.cost + 1e-9 && buys <= 1e-6 && gb >= -1e-6;
};

/** 期間に置く購入が同じ選び方を見分ける署名（次の期間にかかる使い放題の期限を含む）。 */
const planSignature = (
  plan: GroupPlan & { coveredUntil: number },
  end: number,
) =>
  `${plan.coveredUntil > end ? plan.coveredUntil : ""}|${plan.injections
    .map((p) => `${p.toppingId}@${p.day}x${p.count ?? 1}`)
    .join(",")}`;

/**
 * 期間の終わりのシミュレーションの状態の署名。手持ちのバケット・次の期間にかかる使い放題の期限・
 * 案から除く条件（すべて吸収か、補充を買ったか、不足があるか）が同じなら、この先の購入は同じになる。
 * 残量と期限は小数6桁で比べる。
 */
const stateSignature = (
  state: SimState,
  coveredUntil: number,
  end: number,
  allAbsorb: boolean,
) => {
  const lots = state.lots
    .map(
      (lot) =>
        `${lot.expiry.toFixed(6)}:${lot.unlimited ? "u" : lot.remaining.toFixed(6)}:${lot.price}:${lot.capacityGb}:${lot.validity}`,
    )
    .sort()
    .join(",");
  const flags = [
    allAbsorb,
    state.result.fillBuys > 0,
    state.result.shortageGb > CAPACITY_EPSILON_GB,
  ]
    .map((flag) => (flag ? 1 : 0))
    .join("");
  return `${coveredUntil > end ? coveredUntil : ""}|${flags}|${lots}`;
};

export type ComboSearchMode =
  /** 期間ごとに下限が最小の選び方だけをたどる（暫定の最安を早く作るため）。 */
  | "dive"
  /** 分枝限定法で候補の組み合わせを全部調べる。 */
  | "full"
  /** 期間ごとに決めた選び方（path）の1通りだけを調べる。 */
  | { path: readonly number[] };

/**
 * すべての期間で同じトッピングを「跳ねた日すべて／全本数」で置く選び方。トッピングごとに1通り。
 * 暫定の最安を作るのに使う。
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
  const order = base.order + 0.5;
  const limit = () =>
    Math.min(
      Math.round(base.annualCost) - 1,
      Math.round(search.maxCost),
      search.incumbent
        ? Math.round(search.incumbent.cost)
        : Number.POSITIVE_INFINITY,
    );

  // 全部を調べるときは、期間ごとに着いた状態と、そこまでの代金・回数・量のうち最良のものを覚える。
  // 1回の呼び出しの中だけで使う（打ち切られた探索の記録を、調べ直しに持ち越さない）。
  // 劣る経路の先は、優る経路の先より必ず下位なので最安は変わらない。ただし優る経路の先が既にある買い方と
  // 同じ中身（excluded）で除かれた場合、劣る経路の先にある次点は探さない。
  const reached = mode === "full" ? new Map<string, RankKey>() : null;

  // 再帰の中で更新するので、入れ物に持つ。
  const result: {
    found: {
      key: RankKey;
      sim: SimResult;
      choice: number[];
      plans: GroupPlan[];
    } | null;
  } = { found: null };

  const visit = (
    g: number,
    state: SimState,
    coveredUntil: number,
    choice: number[],
    plans: GroupPlan[],
  ) => {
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
    // 前の期間の使い放題で覆われた期間には、別に買わない。買って安くなっても、それはイベントのためではなく
    // 普段の購入の時期がずれた効果なので、「イベント分」として示すと誤解を招く。
    const candidates = isCoveredBy(group, coveredUntil)
      ? [0]
      : typeof mode === "object"
        ? [mode.path[g] ?? 0]
        : Array.from(list.keys());
    // 使い放題は、違う k でも実際に置く購入が同じになることがある（有効期間内の日や、前の期間の
    // 使い放題で覆われた日には置かないため）。同じなら番号の小さい方だけを調べる。
    const plannedSignatures = new Set<string>();
    for (const c of candidates) {
      const option = list[c] as SpikeOption;
      const plan = planOf(group, option, coveredUntil);
      if (option.kind === "unlimited") {
        const signature = planSignature(plan, end);
        if (plannedSignatures.has(signature)) continue;
        plannedSignatures.add(signature);
      }
      if (
        Math.round(state.result.cost + costOf(plan.injections) + fixedAfter) >
        limit()
      ) {
        continue;
      }
      if (search.budget <= 0) {
        if (mode === "full") search.truncated = true;
        break;
      }
      search.budget -= 1;
      const next = cloneSimState(state);
      advanceSim(
        next,
        profile,
        {
          scheduled: [...scheduledIn(group.from, end), ...plan.injections],
          fill,
        },
        end,
      );
      // ここまでの代金＋残りの予定購入＋残りの期間に最低限かかる代金。この先の選び方でもこれより安くはならない。
      const lowerBound =
        next.result.cost +
        fixedAfter +
        futureCostLowerBound(search.bound, next, futureScheduled[g] ?? [], end);
      if (Math.round(lowerBound) > limit()) continue;
      if (reached) {
        const key = stateSignature(
          next,
          plan.coveredUntil,
          end,
          c === 0 && choice.every((x) => x === 0),
        );
        const sofar: RankKey = {
          cost: next.result.cost,
          buys: next.result.buys,
          boughtGb: next.result.boughtGb,
          order: 0,
        };
        const previous = reached.get(key);
        if (previous && dominates(previous, sofar)) continue;
        reached.set(key, sofar);
      }
      children.push({ c, plan, next, lowerBound });
    }
    children.sort((a, b) => a.lowerBound - b.lowerBound || a.c - b.c);
    for (const { c, plan, next, lowerBound } of children) {
      if (Math.round(lowerBound) > limit()) break;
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
        visit(g + 1, next, plan.coveredUntil, nextChoice, nextPlans);
        // 貪欲にたどるときは、下限が最小の選び方だけを調べる。
        if (mode === "dive") return;
        continue;
      }
      const sim = finishSim(next, profile);
      // 賄えない組み合わせ、すべて吸収（元の買い方そのもの）、別のバケットだけで1年を賄う
      // 組み合わせ（別の買い方と同じ）は除く。
      if (sim.shortageGb > CAPACITY_EPSILON_GB) continue;
      if (!nextChoice.some((x) => x !== 0)) continue;
      if (baseScheduled.length === 0 && sim.fillBuys === 0) continue;
      const key: RankKey = {
        cost: sim.cost + base.primeCost,
        buys: sim.buys,
        boughtGb: sim.boughtGb,
        order,
      };
      if (Math.round(key.cost) > limit()) continue;
      if (search.excluded.some((other) => samePurchasesAs(key, other))) {
        continue;
      }
      if (search.incumbent && compareRankKeys(key, search.incumbent) >= 0) {
        continue;
      }
      search.incumbent = key;
      result.found = { key, sim, choice: nextChoice, plans: nextPlans };
    }
  };

  const start = initialSimState();
  advanceSim(
    start,
    profile,
    { scheduled: scheduledIn(0, first.from), fill },
    first.from,
  );
  visit(0, start, Number.NEGATIVE_INFINITY, [], []);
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
 * 分枝限定法の前に暫定の最安を下げ、枝刈りを効きやすくするために使う。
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
        search.budget = groups.length;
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
