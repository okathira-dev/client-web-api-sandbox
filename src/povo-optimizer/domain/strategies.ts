/**
 * 買い方（戦略）の生成・評価・順位付け。
 *
 * 戦略は4系統：
 * - repeat：期間を日数で数えるトッピングを、尽きるか期限切れのたびに買い直す。
 * - annualBase：有効期間365日のトッピングを年1回（365日ごと）に買い、不足分を補充トッピングで賄う。
 * - primeBundle：プライム付き年間トッピングを年1回（再購入は365日経過後のみ）買い、不足分を補充。
 * - subscription：サブスク（暦月で自動購入）を続け、不足分を補充。
 * 補充トッピングは全候補を評価して最安の1つを残す。補充が一度も起きない買い方は補充トッピングを持たない。
 * プライムが必要なとき、プライム付きトッピング以外の戦略には単独加入の年会費を足す。
 */

import { PRIME_STANDALONE_ANNUAL_JPY } from "../consts/catalog";
import {
  DAYS_PER_MONTH,
  DAYS_PER_YEAR,
  SUBSCRIPTION_DELIVERIES_PER_YEAR,
  SUBSCRIPTION_STEADY_YEARS,
} from "../consts/model";
import {
  subscriptionDeliveriesForCount,
  subscriptionDeliveriesWithin,
} from "./calendar";
import { dailyOf } from "./conversions";
import {
  add,
  compare,
  div,
  type Exact,
  mul,
  quotient,
  sub,
  units,
} from "./exact";
import {
  evenProfile,
  type ScheduledPurchase,
  type SimPolicy,
  type SimResult,
  scheduledOf,
  simulate,
  type UsageProfile,
} from "./simulate";
import { annualBaseSteady, repeatSteady, type SteadyMetrics } from "./steady";
import type {
  Evaluation,
  MonthlyTopping,
  PlanContext,
  PrimeBundle,
  RollingTopping,
  Topping,
} from "./types";

export const isRolling = (topping: Topping): topping is RollingTopping =>
  topping.period.kind === "days";
export const isMonthly = (topping: Topping): topping is MonthlyTopping =>
  topping.period.kind === "monthly";
export const isUnlimited = (topping: { capacityGb: number }): boolean =>
  !Number.isFinite(topping.capacityGb);

type GroupCommon = { groupKey: string; index: number };
export type StrategyGroup = GroupCommon &
  (
    | { kind: "repeat"; topping: RollingTopping }
    | {
        kind: "annualBase";
        base: RollingTopping;
        fills: readonly RollingTopping[];
      }
    | {
        kind: "primeBundle";
        bundle: PrimeBundle;
        base: RollingTopping;
        fills: readonly RollingTopping[];
      }
    | {
        kind: "subscription";
        sub: MonthlyTopping;
        fills: readonly RollingTopping[];
      }
  );

type WithoutIndex<T> = T extends unknown ? Omit<T, "index"> : never;

/** プライム付きトッピングを、価格だけ差し替えたベースとして扱う。 */
export const bundleBaseOf = (
  bundle: PrimeBundle,
  base: RollingTopping,
): RollingTopping => ({
  ...base,
  id: bundle.id,
  name: bundle.name,
  price: bundle.price,
});

export const buildStrategyGroups = (ctx: PlanContext): StrategyGroup[] => {
  const rolling = ctx.toppings.filter(isRolling);
  const monthly = ctx.toppings.filter(isMonthly);
  const groups: StrategyGroup[] = [];
  const push = (group: WithoutIndex<StrategyGroup>) => {
    groups.push({ ...group, index: groups.length });
  };
  for (const topping of rolling) {
    push({ kind: "repeat", groupKey: `rep:${topping.id}`, topping });
  }
  for (const base of rolling) {
    if (base.period.days !== DAYS_PER_YEAR || isUnlimited(base)) continue;
    push({
      kind: "annualBase",
      groupKey: `base:${base.id}`,
      base,
      fills: rolling,
    });
  }
  if (ctx.prime.required) {
    for (const bundle of ctx.bundles) {
      const base = rolling.find((topping) => topping.id === bundle.baseId);
      if (!base) continue;
      push({
        kind: "primeBundle",
        groupKey: `bundle:${bundle.id}`,
        bundle,
        base: bundleBaseOf(bundle, base),
        fills: rolling,
      });
    }
  }
  for (const sub of monthly) {
    push({
      kind: "subscription",
      groupKey: `sub:${sub.id}`,
      sub,
      fills: rolling,
    });
  }
  return groups;
};

/** 順位を決める値。買い方の評価と突発専用プランの併用案で共通に使う。 */
export type RankKey = {
  cost: number;
  buys: number;
  boughtGb: number;
  order: number;
};

/**
 * 順位：コスト（円単位に丸めて同額なら同額）→ 購入回数が少ない → 購入量が多い → 生成順。
 * 最後のキーまで使うので、最適は常に1つに決まる。
 */
export const compareRankKeys = (a: RankKey, b: RankKey): number => {
  const costDiff = Math.round(a.cost) - Math.round(b.cost);
  if (costDiff !== 0) return costDiff;
  if (Math.abs(a.buys - b.buys) > 1e-6) return a.buys - b.buys;
  if (Math.abs(a.boughtGb - b.boughtGb) > 1e-6) return b.boughtGb - a.boughtGb;
  return a.order - b.order;
};

export const rankKeyOf = (evaluation: Evaluation): RankKey => ({
  cost: evaluation.annualCost,
  buys: evaluation.buysPerYear,
  boughtGb: evaluation.boughtGbPerYear,
  order: evaluation.order,
});

/**
 * 定常値どうしは、回数と購入量を有理数のまま比べる（年平均の回数は整数にならず、
 * 100万分の1回より小さい差も本当の差なので、誤差の幅でまとめない）。
 * 365日の実額を含む比較は、回数が整数なので compareRankKeys と同じ。
 */
export const compareEvaluations = (a: Evaluation, b: Evaluation): number => {
  if (!a.exactRank || !b.exactRank) {
    return compareRankKeys(rankKeyOf(a), rankKeyOf(b));
  }
  const costDiff = Math.round(a.annualCost) - Math.round(b.annualCost);
  if (costDiff !== 0) return costDiff;
  const buysDiff = compare(a.exactRank.buys, b.exactRank.buys);
  if (buysDiff !== 0) return buysDiff;
  const boughtDiff = compare(b.exactRank.boughtUnits, a.exactRank.boughtUnits);
  if (boughtDiff !== 0) return boughtDiff;
  return a.order - b.order;
};

const primeCostOf = (group: StrategyGroup, ctx: PlanContext): number =>
  ctx.prime.required && group.kind !== "primeBundle"
    ? PRIME_STANDALONE_ANNUAL_JPY
    : 0;

export const baseOfGroup = (group: StrategyGroup): Topping | null => {
  switch (group.kind) {
    case "repeat":
      return null;
    case "subscription":
      return group.sub;
    default:
      return group.base;
  }
};

/** fillName が null なら補充トッピング名を出さない表記（系統の表記）にする。 */
const labelOf = (
  group: StrategyGroup,
  fillUsed: boolean,
  fillName: string | null,
  ctx: PlanContext,
): string => {
  const primeSuffix =
    ctx.prime.required && group.kind !== "primeBundle"
      ? "（＋プライム単独）"
      : "";
  const fillPart = fillUsed
    ? fillName
      ? ` ＋ 足りない分は ${fillName} で買い足し`
      : " ＋ 足りない分を買い足し"
    : "";
  switch (group.kind) {
    case "repeat":
      return `${group.topping.name} を繰り返し買う${primeSuffix}`;
    case "annualBase":
      return `${group.base.name} を年1回${fillPart}${primeSuffix}`;
    case "primeBundle":
      return `${group.bundle.name} を年1回${fillPart}`;
    case "subscription":
      return `${group.sub.name} を毎月自動で買う${fillPart}${primeSuffix}`;
  }
};

const makeEvaluation = (
  group: StrategyGroup,
  fill: RollingTopping | null,
  fillIndex: number,
  metrics: SteadyMetrics,
  ctx: PlanContext,
): Evaluation => {
  const isRepeat = group.kind === "repeat";
  const fillUsed = isRepeat || metrics.fillBuys > 0;
  const base = baseOfGroup(group);
  const primeCost = primeCostOf(group, ctx);
  // 補充が起きないなら、どの補充トッピングでも結果は同じなので持たない。
  const usedFill = !isRepeat && fillUsed ? fill : null;
  return {
    key: usedFill ? `${group.groupKey}+${usedFill.id}` : group.groupKey,
    groupKey: group.groupKey,
    familyKey: usedFill ? `${group.groupKey}+fill` : group.groupKey,
    kind: group.kind,
    label: labelOf(group, usedFill !== null, usedFill?.name ?? null, ctx),
    familyLabel: labelOf(group, usedFill !== null, null, ctx),
    base,
    fill: isRepeat ? group.topping : usedFill,
    fillUsed,
    prime:
      group.kind === "primeBundle"
        ? "bundle"
        : ctx.prime.required
          ? "standalone"
          : "none",
    primeCost,
    annualCost: metrics.cost + primeCost,
    buysPerYear: metrics.buys,
    fillBuysPerYear: metrics.fillBuys,
    boughtGbPerYear: metrics.boughtGb,
    wasteGbPerYear: metrics.wasteGb,
    unitPrice: isRepeat ? group.topping.price : (usedFill?.price ?? null),
    order: group.index * 1000 + fillIndex,
    ...(metrics.exact ? { exactRank: metrics.exact } : {}),
  };
};

/**
 * 補充の本数の下限（整数）。不足量 ÷ 補充1本で使える最大量（容量と「日量×有効日数」の小さい方）を
 * 切り上げる。シミュレーションと同じ厳密な値で数えるので、実際の本数を超えない。
 */
const fillBuysAtLeast = (
  shortage: Exact,
  fill: RollingTopping,
  rate: Exact,
): number => {
  if (compare(shortage, 0) <= 0) return 0;
  const limit = mul(rate, fill.period.days);
  const capacity = isUnlimited(fill) ? limit : units(fill.capacityGb, 3000);
  const perBuy = compare(capacity, limit) < 0 ? capacity : limit;
  const buys = quotient(shortage, perBuy);
  return compare(mul(buys, perBuy), shortage) < 0 ? buys + 1 : buys;
};

const pickBetter = (current: Evaluation | null, next: Evaluation) =>
  !current || compareEvaluations(next, current) < 0 ? next : current;

/**
 * シミュレーションの合計を、365日あたりに直す。days は回した日数。
 * 先に365を掛けてから割る（金額は整数なので、ちょうど 0.5 円になる年額を誤差で切り捨てない）。
 */
const metricsOfSim = (
  sim: SimResult,
  days: number = DAYS_PER_YEAR,
): SteadyMetrics => {
  const perYear = (total: number) =>
    days === DAYS_PER_YEAR ? total : (total * DAYS_PER_YEAR) / days;
  return {
    cost: perYear(sim.cost),
    buys: perYear(sim.buys),
    fillBuys: perYear(sim.fillBuys),
    boughtGb: perYear(sim.boughtGb),
    wasteGb: perYear(sim.wasteGb),
  };
};

/** 年1回のベースを [0, days) に並べる（365日ごと）。 */
const annualScheduleWithin = (
  base: RollingTopping,
  days: number,
): ScheduledPurchase[] => {
  const scheduled: ScheduledPurchase[] = [];
  for (let day = 0; day < days; day += DAYS_PER_YEAR) {
    scheduled.push(scheduledOf(base, day, day + base.period.days));
  }
  return scheduled;
};

export type SteadyOptions = {
  /** 最適の1件だけが要るとき、明らかに高いサブスク系の計算を省く。 */
  winnerOnly?: boolean;
  /**
   * この買い方（Evaluation の key）だけを評価する。補充トッピングを含む key なら、その補充だけで計算する。
   * 補充が起きなければ、結果の key は補充を含まない形になる。
   */
  key?: string;
};

/** Evaluation の key を、買い方の系統と補充トッピングの id に分ける。 */
const splitKey = (key: string): { groupKey: string; fillId: string | null } => {
  const at = key.indexOf("+");
  return at < 0
    ? { groupKey: key, fillId: null }
    : { groupKey: key.slice(0, at), fillId: key.slice(at + 1) };
};

/** Evaluation の key から familyKey を求める（makeEvaluation と同じ規則）。 */
export const familyKeyOfKey = (key: string): string => {
  const { groupKey, fillId } = splitKey(key);
  return fillId === null ? groupKey : `${groupKey}+fill`;
};

/**
 * 定常値の評価器。条件（ctx）ごとに戦略とサブスクの配信日を一度だけ組み立てる。
 * 戻り値の関数は月平均を受け取り、順位順の評価結果を返す。
 */
export const createSteadyEvaluator = (ctx: PlanContext) => {
  const groups = buildStrategyGroups(ctx);
  const subscription = subscriptionDeliveriesForCount(
    ctx.horizonStart,
    SUBSCRIPTION_STEADY_YEARS * SUBSCRIPTION_DELIVERIES_PER_YEAR,
  );

  return (avgMonthly: number, options: SteadyOptions = {}): Evaluation[] => {
    const dailyGb = dailyOf(avgMonthly);
    const results: Evaluation[] = [];
    let best: Evaluation | null = null;
    const target = options.key === undefined ? null : splitKey(options.key);
    const skipsGroup = (group: StrategyGroup) =>
      target !== null && group.groupKey !== target.groupKey;
    const skipsFill = (fill: RollingTopping) =>
      target?.fillId != null && fill.id !== target.fillId;

    for (const group of groups) {
      if (skipsGroup(group)) continue;
      if (group.kind === "repeat") {
        const evaluation = makeEvaluation(
          group,
          null,
          0,
          repeatSteady(group.topping, dailyGb, avgMonthly),
          ctx,
        );
        results.push(evaluation);
        best = pickBetter(best, evaluation);
      } else if (group.kind === "annualBase" || group.kind === "primeBundle") {
        let groupBest: Evaluation | null = null;
        for (let i = 0; i < group.fills.length; i++) {
          const fill = group.fills[i] as RollingTopping;
          if (skipsFill(fill)) continue;
          groupBest = pickBetter(
            groupBest,
            makeEvaluation(
              group,
              fill,
              i,
              annualBaseSteady(group.base, fill, dailyGb, avgMonthly),
              ctx,
            ),
          );
        }
        if (!groupBest) continue;
        // 補充が起きない年間ベースは、同じトッピングの単独繰り返しと同一なので除く。
        if (group.kind === "annualBase" && !groupBest.fillUsed) continue;
        results.push(groupBest);
        best = pickBetter(best, groupBest);
      }
    }

    const { deliveries, endDay } = subscription;
    if (deliveries.length > 0 && endDay > 0) {
      // 暦の4年（1,461〜1,462日）を、ほかの買い方と同じ365日あたりに直す。
      const years = endDay / DAYS_PER_YEAR;
      let profile: UsageProfile | null = null;
      for (const group of groups) {
        if (group.kind !== "subscription" || skipsGroup(group)) continue;
        const scheduled = deliveries.map((d) =>
          scheduledOf(group.sub, d.day, d.expiryDay),
        );
        const baseCost = group.sub.price * deliveries.length;
        // 配信だけでは足りない量（1 GB を 3000 単位とする厳密な値）。使用量はシミュレーションと同じ。
        const rate =
          avgMonthly > 0 ? div(units(avgMonthly, 3000), DAYS_PER_MONTH) : 0;
        const shortage: Exact = isUnlimited(group.sub)
          ? 0
          : sub(
              mul(rate, endDay),
              mul(units(group.sub.capacityGb, 3000), deliveries.length),
            );
        const primeCost = primeCostOf(group, ctx);
        let groupBest: Evaluation | null = null;
        for (let i = 0; i < group.fills.length; i++) {
          const fill = group.fills[i] as RollingTopping;
          if (skipsFill(fill)) continue;
          // 代金の合計の下限（整数）を、実際の評価額と同じ式で年あたりに直す。割り算・足し算・
          // 丸めは大小を保つので、下限の丸めは実際の評価額の丸めを超えない。
          const lowerBound =
            (baseCost + fillBuysAtLeast(shortage, fill, rate) * fill.price) /
              years +
            primeCost;
          // 下限でも負けると分かっている補充は計算しない。
          const bar = options.winnerOnly ? best : groupBest;
          if (bar && Math.round(lowerBound) > Math.round(bar.annualCost)) {
            continue;
          }
          profile ??= evenProfile(dailyGb, endDay, avgMonthly);
          const sim = simulate(profile, { scheduled, fill });
          // 回数は整数、購入量は容量×回数なので、365日あたりの値を有理数で持てる。
          const boughtUnits = add(
            isUnlimited(group.sub)
              ? 0
              : mul(deliveries.length, units(group.sub.capacityGb, 3000)),
            isUnlimited(fill)
              ? 0
              : mul(sim.fillBuys, units(fill.capacityGb, 3000)),
          );
          const metrics: SteadyMetrics = {
            ...metricsOfSim(sim, endDay),
            exact: {
              buys: div(mul(sim.buys, DAYS_PER_YEAR), endDay),
              boughtUnits: div(mul(boughtUnits, DAYS_PER_YEAR), endDay),
            },
          };
          groupBest = pickBetter(
            groupBest,
            makeEvaluation(group, fill, i, metrics, ctx),
          );
          // 補充が起きなければ、どの補充トッピングでも結果は同じ。
          if (sim.fillBuys === 0) break;
        }
        if (!groupBest) continue;
        results.push(groupBest);
        best = pickBetter(best, groupBest);
      }
    }

    if (options.winnerOnly) return best ? [best] : [];
    return results.sort(compareEvaluations);
  };
};

export type SteadyEvaluator = ReturnType<typeof createSteadyEvaluator>;

/* ============ 集計期間（365日）の実額 ============ */

export type LiteralEvaluation = Evaluation & {
  policy: SimPolicy;
  sim: SimResult;
};

/** 戦略と補充トッピングから、集計期間のシミュレーション条件を作る。 */
export const literalPolicyOf = (
  group: StrategyGroup,
  fill: RollingTopping | null,
  ctx: PlanContext,
  days: number,
): SimPolicy => {
  switch (group.kind) {
    case "repeat":
      return { scheduled: [], fill: group.topping };
    case "subscription":
      return {
        scheduled: subscriptionDeliveriesWithin(ctx.horizonStart, days).map(
          (d) => scheduledOf(group.sub, d.day, d.expiryDay),
        ),
        fill,
      };
    default:
      return { scheduled: annualScheduleWithin(group.base, days), fill };
  }
};

/** 使用量を賄えない（補充トッピングがない）結果は null。 */
const literalEvaluationOf = (
  group: StrategyGroup,
  fill: RollingTopping | null,
  fillIndex: number,
  profile: UsageProfile,
  ctx: PlanContext,
): LiteralEvaluation | null => {
  const policy = literalPolicyOf(group, fill, ctx, profile.days);
  const sim = simulate(profile, policy);
  if (sim.shortageGb > 0) return null;
  return {
    ...makeEvaluation(group, fill, fillIndex, metricsOfSim(sim), ctx),
    policy,
    sim,
  };
};

const pickBetterLiteral = (
  current: LiteralEvaluation | null,
  next: LiteralEvaluation | null,
): LiteralEvaluation | null =>
  next && (!current || compareEvaluations(next, current) < 0) ? next : current;

/** 系統の中で最安の補充トッピングを選んだ実額。 */
export const bestLiteralOfGroup = (
  group: StrategyGroup,
  profile: UsageProfile,
  ctx: PlanContext,
): LiteralEvaluation | null => {
  if (group.kind === "repeat") {
    return literalEvaluationOf(group, null, 0, profile, ctx);
  }
  let best: LiteralEvaluation | null = null;
  for (let i = 0; i < group.fills.length; i++) {
    const evaluation = literalEvaluationOf(
      group,
      group.fills[i] as RollingTopping,
      i,
      profile,
      ctx,
    );
    best = pickBetterLiteral(best, evaluation);
    // 補充が起きなければ、どの補充トッピングでも結果は同じ。
    if (evaluation && evaluation.sim.fillBuys === 0) break;
  }
  return best;
};

/**
 * 集計期間を残量ゼロから回した実額（購入は整数回）。系統ごとに最安の補充を残す。
 * プライム単独の年会費は1年分を足す。
 */
export const evaluateLiteral = (
  profile: UsageProfile,
  ctx: PlanContext,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): LiteralEvaluation[] => {
  const results: LiteralEvaluation[] = [];
  for (const group of groups) {
    const best = bestLiteralOfGroup(group, profile, ctx);
    if (!best) continue;
    // 補充が起きない年間ベースは、同じトッピングの単独繰り返しと同一なので除く。
    if (group.kind === "annualBase" && !best.fillUsed) continue;
    results.push(best);
  }
  return results.sort(compareEvaluations);
};

/**
 * 選んだ買い方を、別の使用量でそのまま回した実額。
 * 補充トッピングを使う買い方は同じ補充のまま回す。補充を使わない買い方は補充の種類が決まっていないので、
 * その使用量で最安の補充を選ぶ。
 */
export const literalOfEvaluation = (
  evaluation: Evaluation,
  profile: UsageProfile,
  ctx: PlanContext,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): LiteralEvaluation | null => {
  const group = groups.find((g) => g.groupKey === evaluation.groupKey);
  if (!group) return null;
  if (group.kind === "repeat" || !evaluation.fill) {
    return bestLiteralOfGroup(group, profile, ctx);
  }
  const fill = evaluation.fill;
  const fillIndex = Math.max(
    0,
    group.fills.findIndex((f) => f.id === fill.id),
  );
  return literalEvaluationOf(group, fill, fillIndex, profile, ctx);
};
