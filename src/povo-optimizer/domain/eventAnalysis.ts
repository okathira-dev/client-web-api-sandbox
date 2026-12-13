/**
 * イベントを反映した集計期間（365日）での比較。
 * 全戦略を残量ゼロから回し直し、突発専用プランの併用案も同じ順位表に入れる。
 */

import { EVENT_RANKING_LIMIT } from "../consts/model";
import { createComboBound } from "./comboBound";
import { type BuiltDaily, buildEventDaily, type UsageEvent } from "./events";
import { evenProfile, profileOfDaily, type UsageProfile } from "./simulate";
import {
  comboRankKey,
  createComboSearch,
  type SpikeCombo,
  spikeComboFor,
  spikeGroupsOf,
  spikeOptionsOf,
} from "./spikeCombo";
import {
  bestLiteralOfGroup,
  buildStrategyGroups,
  compareEvaluations,
  compareRankKeys,
  evaluateLiteral,
  isRolling,
  type LiteralEvaluation,
  literalOfEvaluation,
  type RankKey,
  rankKeyOf,
  type StrategyGroup,
} from "./strategies";
import type { Evaluation, PlanContext } from "./types";

export type EventRow =
  | {
      kind: "strategy";
      evaluation: LiteralEvaluation;
      /** 同じ買い方（補充トッピングも同じ）を、イベントなし（通常ペース）で回した実額。 */
      normalCost: number | null;
    }
  | { kind: "combo"; combo: SpikeCombo };

export const rowCost = (row: EventRow): number =>
  row.kind === "combo" ? row.combo.cost : row.evaluation.annualCost;

const rowRankKey = (row: EventRow): RankKey =>
  row.kind === "combo" ? comboRankKey(row.combo) : rankKeyOf(row.evaluation);

/** 順位は買い方の一覧と同じ：円単位のコスト → 購入回数 → 購入量 → 生成順。 */
const compareRows = (a: EventRow, b: EventRow): number =>
  compareRankKeys(rowRankKey(a), rowRankKey(b));

export type EventAnalysis = {
  built: BuiltDaily;
  rows: EventRow[];
  best: EventRow | null;
  combo: SpikeCombo | null;
  /** 通常時（定常値）の最適を、そのままイベント込みの期間で回した実額。 */
  normalWinner: LiteralEvaluation | null;
  /** 通常時の最適を、イベントなしの期間で回した実額。 */
  normalWinnerBaseline: LiteralEvaluation | null;
  /** 併用案の組み合わせを調べきれなかったか（期間が非常に多いとき）。 */
  comboSearchTruncated: boolean;
};

/**
 * 併用案の元にする買い方。365日の実額で比べた全系統（補充はイベント込みで最安のもの）に、
 * 補充をイベントなしで最安のものにした版と、通常時の最適を加える。
 * 跳ね分を専用のバケットで逃がすなら、残る使い方は通常ペースに近いため。
 */
const comboBasesOf = (
  ranked: readonly LiteralEvaluation[],
  normalWinner: LiteralEvaluation | null,
  profile: UsageProfile,
  normalProfile: UsageProfile,
  ctx: PlanContext,
  groups: readonly StrategyGroup[],
): LiteralEvaluation[] => {
  const bases = new Map<string, LiteralEvaluation>();
  for (const evaluation of ranked) bases.set(evaluation.key, evaluation);
  if (normalWinner) bases.set(normalWinner.key, normalWinner);
  for (const group of groups) {
    if (group.kind === "repeat") continue;
    const normalBest = bestLiteralOfGroup(group, normalProfile, ctx);
    const fill = normalBest?.fill;
    if (!normalBest || !fill || bases.has(`${group.groupKey}+${fill.id}`)) {
      continue;
    }
    const variant = literalOfEvaluation(normalBest, profile, ctx, groups);
    if (variant) bases.set(variant.key, variant);
  }
  // 安い買い方から調べると、早く見つかる併用案で後の探索を打ち切りやすい。
  return [...bases.values()].sort(compareEvaluations);
};

export const analyzeEvents = (
  avgMonthly: number,
  events: readonly UsageEvent[],
  ctx: PlanContext,
  steadyWinner: Evaluation | null,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): EventAnalysis => {
  const built = buildEventDaily(avgMonthly, events, ctx.horizonStart);
  const profile = profileOfDaily(built.daily);
  const normalProfile = evenProfile(built.normalDailyGb, built.daily.length);
  const ranked = evaluateLiteral(profile, ctx, groups);
  const normalWinner = steadyWinner
    ? literalOfEvaluation(steadyWinner, profile, ctx, groups)
    : null;
  const normalWinnerBaseline = steadyWinner
    ? literalOfEvaluation(steadyWinner, normalProfile, ctx, groups)
    : null;

  let combo: SpikeCombo | null = null;
  let comboSearchTruncated = false;
  const spikeGroups = spikeGroupsOf(built);
  if (spikeGroups.length > 0) {
    const options = spikeOptionsOf(spikeGroups, ctx);
    const bases = comboBasesOf(
      ranked,
      normalWinner,
      profile,
      normalProfile,
      ctx,
      groups,
    );
    // 順位表（上位 EVENT_RANKING_LIMIT 件）に入らない併用案は探さない。
    const search = createComboSearch(
      ranked[EVENT_RANKING_LIMIT - 1]?.annualCost ?? Number.POSITIVE_INFINITY,
      createComboBound(profile, spikeGroups, ctx.toppings.filter(isRolling)),
    );
    for (const base of bases) {
      const candidate = spikeComboFor(
        base,
        profile,
        spikeGroups,
        options,
        search,
      );
      if (
        candidate &&
        (!combo ||
          compareRankKeys(comboRankKey(candidate), comboRankKey(combo)) < 0)
      ) {
        combo = candidate;
      }
    }
    comboSearchTruncated = search.truncated;
  }

  const rows: EventRow[] = ranked
    .slice(0, EVENT_RANKING_LIMIT)
    .map((evaluation) => ({ kind: "strategy", evaluation, normalCost: null }));
  if (combo) rows.push({ kind: "combo", combo });
  rows.sort(compareRows);
  const visible = rows.slice(0, EVENT_RANKING_LIMIT);
  if (!visible.some((row) => row.kind === "combo")) combo = null;
  const limited = visible.map((row) =>
    row.kind === "strategy"
      ? {
          ...row,
          normalCost:
            literalOfEvaluation(row.evaluation, normalProfile, ctx, groups)
              ?.annualCost ?? null,
        }
      : row,
  );

  return {
    built,
    rows: limited,
    best: limited[0] ?? null,
    combo,
    normalWinner,
    normalWinnerBaseline,
    comboSearchTruncated,
  };
};
