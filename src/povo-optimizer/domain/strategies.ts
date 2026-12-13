/**
 * 買い方（戦略）の生成・評価・順位付け。
 *
 * 戦略は4系統：
 * - repeat：期間を日数で数えるトッピングを、尽きるか期限切れのたびに買い直す。
 * - annualBase：有効期間365日のトッピングを年1回（365日ごと）に買い、不足分を補充トッピングで賄う。
 * - primeBundle：プライム付き年間トッピングを年1回（再購入は365日経過後のみ）買い、不足分を補充。
 * - subscription：サブスク（暦月で自動購入）を続け、不足分を補充。
 * 補充トッピングは全候補を評価して最安の1つを残す。
 * プライムが必要なとき、プライム付きトッピング以外の戦略には単独加入の年会費を足す。
 */

import { PRIME_STANDALONE_ANNUAL_JPY } from "../consts/catalog";
import {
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
  evenDaily,
  type ScheduledPurchase,
  type SimPolicy,
  type SimResult,
  scheduledOf,
  simulateDaily,
} from "./simulate";
import {
  annualBaseSteady,
  fillBuysLowerBound,
  repeatSteady,
  type SteadyMetrics,
} from "./steady";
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
  pricing: PlanContext["prime"]["bundlePricing"],
): RollingTopping => ({
  ...base,
  id: bundle.id,
  name: bundle.name,
  price: pricing === "campaign" ? bundle.campaignPrice : bundle.regularPrice,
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
        base: bundleBaseOf(bundle, base, ctx.prime.bundlePricing),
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

/**
 * 順位：年コスト（円単位に丸めて同額なら同額）→ 購入回数が少ない → 購入量が多い → 生成順。
 * 最後のキーまで使うので、最適は常に1つに決まる。
 */
export const compareEvaluations = (a: Evaluation, b: Evaluation): number => {
  const costDiff = Math.round(a.annualCost) - Math.round(b.annualCost);
  if (costDiff !== 0) return costDiff;
  if (Math.abs(a.buysPerYear - b.buysPerYear) > 1e-6) {
    return a.buysPerYear - b.buysPerYear;
  }
  if (Math.abs(a.boughtGbPerYear - b.boughtGbPerYear) > 1e-6) {
    return b.boughtGbPerYear - a.boughtGbPerYear;
  }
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
      ? ` ＋ 不足分は ${fillName}`
      : " ＋ 不足分を補充"
    : "";
  switch (group.kind) {
    case "repeat":
      return `${group.topping.name} を繰り返し購入${primeSuffix}`;
    case "annualBase":
      return `${group.base.name} を年1回${fillPart}${primeSuffix}`;
    case "primeBundle":
      return `${group.bundle.name} を年1回${fillPart}`;
    case "subscription":
      return `${group.sub.name} を継続${fillPart}${primeSuffix}`;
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
  const effectiveFill = isRepeat ? group.topping : fill;
  const fillUsed = isRepeat || metrics.fillBuys > 1e-9;
  const base = baseOfGroup(group);
  const primeCost = primeCostOf(group, ctx);
  const usedFill = !isRepeat && fillUsed ? fill : null;
  return {
    key: usedFill ? `${group.groupKey}+${usedFill.id}` : group.groupKey,
    groupKey: group.groupKey,
    familyKey: usedFill ? `${group.groupKey}+fill` : group.groupKey,
    kind: group.kind,
    label: labelOf(group, usedFill !== null, usedFill?.name ?? null, ctx),
    familyLabel: labelOf(group, usedFill !== null, null, ctx),
    base,
    fill: effectiveFill,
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
    unitPrice: effectiveFill?.price ?? base?.price ?? 0,
    order: group.index * 1000 + fillIndex,
  };
};

const pickBetter = (current: Evaluation | null, next: Evaluation) =>
  !current || compareEvaluations(next, current) < 0 ? next : current;

const metricsOfSim = (sim: SimResult, years: number): SteadyMetrics => ({
  cost: sim.cost / years,
  buys: sim.buys / years,
  fillBuys: sim.fillBuys / years,
  boughtGb: sim.boughtGb / years,
  wasteGb: sim.wasteGb / years,
});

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

    for (const group of groups) {
      if (group.kind === "repeat") {
        const evaluation = makeEvaluation(
          group,
          null,
          0,
          repeatSteady(group.topping, dailyGb),
          ctx,
        );
        results.push(evaluation);
        best = pickBetter(best, evaluation);
      } else if (group.kind === "annualBase" || group.kind === "primeBundle") {
        let groupBest: Evaluation | null = null;
        for (let i = 0; i < group.fills.length; i++) {
          const fill = group.fills[i] as RollingTopping;
          groupBest = pickBetter(
            groupBest,
            makeEvaluation(
              group,
              fill,
              i,
              annualBaseSteady(group.base, fill, dailyGb),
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
      const years = SUBSCRIPTION_STEADY_YEARS;
      let daily: number[] | null = null;
      for (const group of groups) {
        if (group.kind !== "subscription") continue;
        const scheduled = deliveries.map((d) =>
          scheduledOf(group.sub, d.day, d.expiryDay),
        );
        const baseCostPerYear = (group.sub.price * deliveries.length) / years;
        const shortageGb = Math.max(
          0,
          dailyGb * endDay - group.sub.capacityGb * deliveries.length,
        );
        const primeCost = primeCostOf(group, ctx);
        let groupBest: Evaluation | null = null;
        for (let i = 0; i < group.fills.length; i++) {
          const fill = group.fills[i] as RollingTopping;
          const lowerBound =
            baseCostPerYear +
            (fillBuysLowerBound(shortageGb, fill, dailyGb) * fill.price) /
              years +
            primeCost;
          // 下限でも負けると分かっている補充は計算しない。
          const bar = options.winnerOnly ? best : groupBest;
          if (bar && Math.round(lowerBound) > Math.round(bar.annualCost)) {
            continue;
          }
          daily ??= evenDaily(dailyGb, endDay);
          const sim = simulateDaily(daily, { scheduled, fill });
          groupBest = pickBetter(
            groupBest,
            makeEvaluation(group, fill, i, metricsOfSim(sim, years), ctx),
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

const literalEvaluationOf = (
  group: StrategyGroup,
  fill: RollingTopping | null,
  fillIndex: number,
  daily: readonly number[],
  ctx: PlanContext,
): LiteralEvaluation => {
  const policy = literalPolicyOf(group, fill, ctx, daily.length);
  const sim = simulateDaily(daily, policy);
  return {
    ...makeEvaluation(group, fill, fillIndex, metricsOfSim(sim, 1), ctx),
    policy,
    sim,
  };
};

/**
 * 集計期間を残量ゼロから日次でそのまま回した実額（購入は整数回）。
 * プライム単独の年会費は1年分を足す。
 */
export const evaluateLiteral = (
  daily: readonly number[],
  ctx: PlanContext,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): LiteralEvaluation[] => {
  const results: LiteralEvaluation[] = [];
  for (const group of groups) {
    if (group.kind === "repeat") {
      results.push(literalEvaluationOf(group, null, 0, daily, ctx));
      continue;
    }
    let groupBest: LiteralEvaluation | null = null;
    for (let i = 0; i < group.fills.length; i++) {
      const evaluation = literalEvaluationOf(
        group,
        group.fills[i] as RollingTopping,
        i,
        daily,
        ctx,
      );
      if (!groupBest || compareEvaluations(evaluation, groupBest) < 0) {
        groupBest = evaluation;
      }
      if (evaluation.sim.fillBuys === 0) break;
    }
    if (!groupBest) continue;
    if (group.kind === "annualBase" && !groupBest.fillUsed) continue;
    results.push(groupBest);
  }
  return results.sort(compareEvaluations);
};

/** 定常値で選んだ買い方（不足分のトッピングも同じ）を、集計期間でそのまま回した実額。 */
export const literalOfEvaluation = (
  evaluation: Evaluation,
  daily: readonly number[],
  ctx: PlanContext,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): LiteralEvaluation | null => {
  const group = groups.find((g) => g.groupKey === evaluation.groupKey);
  if (!group) return null;
  const fill = group.kind === "repeat" ? null : evaluation.fill;
  const fillIndex =
    group.kind === "repeat" || !fill
      ? 0
      : Math.max(
          0,
          group.fills.findIndex((f) => f.id === fill.id),
        );
  return literalEvaluationOf(group, fill, fillIndex, daily, ctx);
};
