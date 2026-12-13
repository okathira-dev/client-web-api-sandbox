/**
 * イベントを反映した集計期間（365日）での比較。
 * 全戦略を残量ゼロから回し直し、イベント分を別に買う案も同じ順位表に入れる。
 */

import {
  COMBO_DIVE_NODE_BUDGET,
  COMBO_IMPROVE_PASSES,
  COMBO_SEARCH_NODE_BUDGET,
  EVENT_RANKING_LIMIT,
} from "../consts/model";
import { createComboBound } from "./comboBound";
import { type BuiltDaily, buildEventDaily, type UsageEvent } from "./events";
import { evenProfile, profileOfDaily, type UsageProfile } from "./simulate";
import {
  comboRankKey,
  createComboSearch,
  improveCombo,
  type SpikeCombo,
  samePurchasesAs,
  spikeComboFor,
  spikeGroupsOf,
  spikeOptionsOf,
  uniformPathsOf,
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
  /** 長く使ったときの最適（定常値）を、そのままイベント込みの期間で回した実額。 */
  normalWinner: LiteralEvaluation | null;
  /** 長く使ったときの最適を、イベントなしの期間で回した実額。 */
  normalWinnerBaseline: LiteralEvaluation | null;
  /** イベントがないときの、この期間（365日）の最安。 */
  plainBest: LiteralEvaluation | null;
  /** plainBest と同じ買い方を、イベント込みで回した実額。 */
  plainBestWithEvents: LiteralEvaluation | null;
  /** 別に買う案の組み合わせを調べきれなかったか（期間が非常に多いとき）。 */
  comboSearchTruncated: boolean;
  /** 全探索で使った回数（計測用）。 */
  nodesUsed: number;
};

const betterCombo = (
  current: SpikeCombo | null,
  next: SpikeCombo | null,
): SpikeCombo | null =>
  next &&
  (!current || compareRankKeys(comboRankKey(next), comboRankKey(current)) < 0)
    ? next
    : current;

/** 別に買う案が、既にある買い方と同じ中身（金額・購入回数・購入量が同じ）か。 */
const sameAsStrategy = (combo: SpikeCombo, rows: readonly EventRow[]) =>
  rows.some(
    (row) =>
      row.kind === "strategy" &&
      samePurchasesAs(comboRankKey(combo), rankKeyOf(row.evaluation)),
  );

/**
 * 併用案の元にする買い方。365日の実額で比べた全系統（補充はイベント込みで最安のもの）に、
 * 補充をイベントなしで最安のものにした版と、通常時の最適を加える。
 * 跳ね分を専用のバケットで逃がすなら、残る使い方は通常ペースに近いため。
 */
const comboBasesOf = (
  ranked: readonly LiteralEvaluation[],
  extra: readonly (LiteralEvaluation | null)[],
  profile: UsageProfile,
  normalProfile: UsageProfile,
  ctx: PlanContext,
  groups: readonly StrategyGroup[],
): LiteralEvaluation[] => {
  const bases = new Map<string, LiteralEvaluation>();
  for (const evaluation of ranked) bases.set(evaluation.key, evaluation);
  for (const evaluation of extra) {
    if (evaluation) bases.set(evaluation.key, evaluation);
  }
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
  /** 探索の回数の上限（テスト・計測用。省略時は COMBO_SEARCH_NODE_BUDGET）。 */
  nodeBudget: number = COMBO_SEARCH_NODE_BUDGET,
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
  const plainBest = evaluateLiteral(normalProfile, ctx, groups)[0] ?? null;
  const plainBestWithEvents = plainBest
    ? literalOfEvaluation(plainBest, profile, ctx, groups)
    : null;

  let combo: SpikeCombo | null = null;
  let comboSearchTruncated = false;
  let nodesUsed = 0;
  const spikeGroups = spikeGroupsOf(built);
  if (spikeGroups.length > 0) {
    const options = spikeOptionsOf(spikeGroups, ctx);
    const bases = comboBasesOf(
      ranked,
      [normalWinner, plainBestWithEvents],
      profile,
      normalProfile,
      ctx,
      groups,
    );
    // 順位表（上位 EVENT_RANKING_LIMIT 件）に入らない案は探さない。順位表の買い方と同じ中身の案は
    // 別の行として出さないので、それを除いた中で最安の案を探す。
    const shown = ranked.slice(0, EVENT_RANKING_LIMIT);
    const search = createComboSearch(
      ranked[EVENT_RANKING_LIMIT - 1]?.annualCost ?? Number.POSITIVE_INFINITY,
      createComboBound(profile, spikeGroups, ctx.toppings.filter(isRolling)),
      shown.map(rankKeyOf),
    );
    // まず元の買い方ごとに、全期間で同じトッピングを置く案と、貪欲に1通りたどる案で暫定の最安を作り、
    // 枝刈りを効きやすくする。
    const uniformPaths = uniformPathsOf(options);
    for (const base of bases) {
      for (const path of uniformPaths) {
        search.budget = spikeGroups.length;
        combo = betterCombo(
          combo,
          spikeComboFor(base, profile, spikeGroups, options, search, { path }),
        );
      }
      search.budget = COMBO_DIVE_NODE_BUDGET;
      combo = betterCombo(
        combo,
        spikeComboFor(base, profile, spikeGroups, options, search, "dive"),
      );
    }
    // 暫定の最安を、1期間ずつ選び方を入れ替えて改善する。
    if (combo) {
      combo = improveCombo(
        combo,
        profile,
        spikeGroups,
        options,
        search,
        COMBO_IMPROVE_PASSES,
      );
    }
    // 次に元の買い方ごとに回数の上限を分けて全部調べる。使い残しは後の買い方に回し、
    // 上限で打ち切られた買い方は、残った回数でもう一度調べ直す（暫定の最安が下がっているので速く終わる）。
    let pool = nodeBudget;
    let pending = bases;
    for (let round = 0; round < 2 && pending.length > 0; round++) {
      const truncated: LiteralEvaluation[] = [];
      for (let i = 0; i < pending.length; i++) {
        const share = Math.floor(pool / (pending.length - i));
        search.budget = share;
        search.truncated = false;
        combo = betterCombo(
          combo,
          spikeComboFor(
            pending[i] as LiteralEvaluation,
            profile,
            spikeGroups,
            options,
            search,
          ),
        );
        pool -= share - search.budget;
        if (search.truncated) truncated.push(pending[i] as LiteralEvaluation);
      }
      pending = truncated;
    }
    search.truncated = pending.length > 0;
    nodesUsed = nodeBudget - pool;
    comboSearchTruncated = search.truncated;
  }

  const rows: EventRow[] = ranked
    .slice(0, EVENT_RANKING_LIMIT)
    .map((evaluation) => ({ kind: "strategy", evaluation, normalCost: null }));
  // 既にある買い方と同じ中身になる案（例：繰り返し＋1年分を別に1本＝年1回＋買い足し）は出さない。
  if (combo && !sameAsStrategy(combo, rows))
    rows.push({ kind: "combo", combo });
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
    plainBest,
    plainBestWithEvents,
    comboSearchTruncated,
    nodesUsed,
  };
};
