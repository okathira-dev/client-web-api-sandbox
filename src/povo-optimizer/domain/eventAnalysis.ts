/**
 * イベントを反映した集計期間（365日）での比較。
 * 全戦略を残量ゼロから回し直し、イベント分を別に買う案も同じ順位表に入れる。
 */

import {
  COMBO_DIVE_NODE_BUDGET,
  COMBO_IMPROVE_PASSES,
  COMBO_PREVIEW_VISIT_LIMITS,
  EVENT_RANKING_LIMIT,
} from "../consts/model";
import { createComboBound } from "./comboBound";
import { earlyPathsOf, peakPathsOf } from "./comboSeeds";
import { createCreditBound } from "./creditBound";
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

  /**
   * 別に買う案の探索の状態（画面では探索を別のスレッドで行う）。
   * pending は探している途中、failed は探索に失敗して併用案を含まない順位表を出している状態。
   */
  comboStatus: "pending" | "failed" | "done";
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
  // 安い買い方から調べると、早く見つかる併用案で後の枝を省きやすい。
  return [...bases.values()].sort(compareEvaluations);
};

/** 併用案を探す前に決まる部分（軽い）。 */
export type EventAnalysisDraft = {
  built: BuiltDaily;
  profile: UsageProfile;
  normalProfile: UsageProfile;
  ranked: LiteralEvaluation[];
  normalWinner: LiteralEvaluation | null;
  normalWinnerBaseline: LiteralEvaluation | null;
  plainBest: LiteralEvaluation | null;
  plainBestWithEvents: LiteralEvaluation | null;
};

export const prepareEventAnalysis = (
  avgMonthly: number,
  events: readonly UsageEvent[],
  ctx: PlanContext,
  steadyWinner: Evaluation | null,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): EventAnalysisDraft => {
  const built = buildEventDaily(avgMonthly, events, ctx.horizonStart);
  const profile = profileOfDaily(built.daily, built.exact);
  const normalProfile = evenProfile(
    built.normalDailyGb,
    built.daily.length,
    avgMonthly,
  );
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
  return {
    built,
    profile,
    normalProfile,
    ranked,
    normalWinner,
    normalWinnerBaseline,
    plainBest,
    plainBestWithEvents,
  };
};

export type ComboSearchResult = {
  combo: SpikeCombo | null;

  /** 全探索で使った回数（計測用）。 */
  nodesUsed: number;
};

/**
 * 進み具合（画面のゲージ）の配分。初期値づくりに PROGRESS_SEEDING、下見の回に PROGRESS_PREVIEW を
 * 割り当て、回数を限らない最後の回に残りを割り当てる。計測した入力では、時間の大半は最後の回で使った。
 * 元の買い方ごとの探索の重さは前もって分からないので、各回の中では元の買い方の数で等分する（目安）。
 */
const PROGRESS_SEEDING = 0.15;
const PROGRESS_PREVIEW = 0.1;
const progressOfPass = (pass: number, passes: number) =>
  PROGRESS_SEEDING + (PROGRESS_PREVIEW * pass) / Math.max(passes - 1, 1);
/**
 * 探索木の調べ終えた割合（各節の割り当てを子の数で等分した和）を、時間の進みに近づける。
 * 安い順に調べるので最初の枝ほど時間がかかり、割合は初め遅く終わりに速く進む。計測した入力では
 * 立方根を取るとおおむね経過時間に比例した。
 */
const progressCurve = (done: number) => Math.cbrt(done);

/** イベント分を別に買う案（併用案）を探す（重い）。 */
export const searchEventCombo = (
  draft: EventAnalysisDraft,
  ctx: PlanContext,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
  report?: (fraction: number) => void,
): ComboSearchResult => {
  const { built, profile, normalProfile, ranked } = draft;
  // 配分の足し算の丸めで戻ったり 1 を超えたりしないように、報告する値を揃える。
  let reported = 0;
  const onProgress =
    report &&
    ((fraction: number) => {
      reported = Math.min(1, Math.max(reported, fraction));
      report(reported);
    });
  let combo: SpikeCombo | null = null;
  const spikeGroups = spikeGroupsOf(built);
  if (spikeGroups.length === 0) {
    return { combo: null, nodesUsed: 0 };
  }
  const options = spikeOptionsOf(spikeGroups, ctx);
  const bases = comboBasesOf(
    ranked,
    [draft.normalWinner, draft.plainBestWithEvents],
    profile,
    normalProfile,
    ctx,
    groups,
  );
  // 順位表（上位 EVENT_RANKING_LIMIT 件）に入らない案は探さない。順位表の買い方と同じ中身の案は
  // 別の行として出さないので、それを除いた中で最安の案を探す。
  const shown = ranked.slice(0, EVENT_RANKING_LIMIT);
  const rolling = ctx.toppings.filter(isRolling);
  const search = createComboSearch(
    ranked[EVENT_RANKING_LIMIT - 1]?.annualCost ?? Number.POSITIVE_INFINITY,
    createComboBound(profile, spikeGroups, rolling),
    shown.map(rankKeyOf),
    createCreditBound(profile, spikeGroups, options, rolling),
  );
  // まず元の買い方ごとに、全期間で同じトッピングを置く案と、貪欲に1通りたどる案で探索の初期値を作り、
  // 枝刈りを効きやすくする。
  const uniformPaths = uniformPathsOf(options);
  for (const [i, base] of bases.entries()) {
    for (const path of uniformPaths) {
      combo = betterCombo(
        combo,
        spikeComboFor(base, profile, spikeGroups, options, search, { path }),
      );
    }
    search.diveRemaining = COMBO_DIVE_NODE_BUDGET;
    combo = betterCombo(
      combo,
      spikeComboFor(base, profile, spikeGroups, options, search, "dive"),
    );
    onProgress?.((PROGRESS_SEEDING * 0.6 * (i + 1)) / bases.length);
  }
  // 探索の初期値を、1期間ずつ選び方を入れ替えて改善する。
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
  onProgress?.(PROGRESS_SEEDING * 0.8);
  const early = earlyPathsOf(options);
  for (const base of bases) {
    if (base.policy.scheduled.length) continue;
    const tryPath = (path: number[]) => {
      combo = betterCombo(
        combo,
        spikeComboFor(base, profile, spikeGroups, options, search, { path }),
      );
    };
    for (const path of early) tryPath(path);
    const fill = base.policy.fill;
    if (fill && fill.period.days <= 30 && fill.capacityGb <= 30) {
      for (const path of peakPathsOf(spikeGroups, options)) tryPath(path);
    }
  }
  // 長い期間が続くときは、年の初めに大容量を置き、年末側から使い放題を増やした案も試す。
  if (
    spikeGroups.length >= 8 &&
    spikeGroups.every((g) => g.daysWithExcess >= 10)
  ) {
    const full = options.map((list) =>
      list.findIndex((o) => o.kind === "unlimited" && o.full),
    );
    for (const base of bases) {
      if (
        base.policy.scheduled.length ||
        !base.policy.fill ||
        base.policy.fill.price > 1500
      )
        continue;
      for (let j = 0; j < 2; j++) {
        const large =
          options[j]?.findIndex(
            (o) => o.kind === "bucket" && o.topping.capacityGb >= 1000,
          ) ?? -1;
        if (large < 0 || full.some((x) => x < 0)) continue;
        for (let k = options.length - 1; k > j; k--) {
          for (const [c, o] of (options[k] ?? []).entries()) {
            if (o.kind !== "unlimited") continue;
            const path = full.map((x, i) =>
              i === j ? large : i === k ? c : i < j || i > k ? x : 0,
            );
            combo = betterCombo(
              combo,
              spikeComboFor(base, profile, spikeGroups, options, search, {
                path,
              }),
            );
          }
        }
      }
    }
  }
  // 上の試行で得た最安を上限に、全ての元の買い方で同額を含めて調べる。
  // 最安の案が後ろの元の買い方にあると、前の元の買い方を緩い上限のまま調べ尽くすことになる。
  // そこで先に回数を限って全部を下見し、途中でやめた元の買い方だけ、下がった上限で初めから調べ直す。
  // 最後の回は回数を限らないので、結果は限らないときと同じ順位になる。
  let pending = bases;
  const passes = [...COMBO_PREVIEW_VISIT_LIMITS, undefined];
  for (const [pass, visitLimit] of passes.entries()) {
    const unfinished: typeof bases = [];
    // この回の進み具合の範囲。最後の回（回数を限らない回）に残りをすべて割り当てる。
    const last = pass === passes.length - 1;
    const from = progressOfPass(pass, passes.length);
    const to = last ? 1 : progressOfPass(pass + 1, passes.length);
    for (const [i, base] of pending.entries()) {
      search.visitLimit = visitLimit;
      search.interrupted = false;
      const share = (to - from) / pending.length;
      const start = from + share * i;
      // 下見の回は途中でやめることがあるので、元の買い方ごとに区切って進める。
      search.onProgress =
        onProgress && last
          ? (done) => onProgress(start + share * progressCurve(done))
          : undefined;
      combo = betterCombo(
        combo,
        spikeComboFor(base, profile, spikeGroups, options, search),
      );
      onProgress?.(start + share);
      if (search.interrupted) unfinished.push(base);
    }
    pending = unfinished;
  }
  search.onProgress = undefined;
  search.visitLimit = undefined;
  search.interrupted = false;
  onProgress?.(1);
  return { combo, nodesUsed: search.nodesUsed };
};

/** 併用案を順位表に入れて、表示する結果を作る。 */
export const finishEventAnalysis = (
  draft: EventAnalysisDraft,
  /** 探索の結果。探している途中なら null、失敗したら "failed"（どちらも併用案のない順位表を作る）。 */
  found: ComboSearchResult | "failed" | null,
  ctx: PlanContext,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): EventAnalysis => {
  const { ranked, normalProfile } = draft;
  const result = found === "failed" ? null : found;
  let combo = result?.combo ?? null;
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
    built: draft.built,
    rows: limited,
    best: limited[0] ?? null,
    combo,
    normalWinner: draft.normalWinner,
    normalWinnerBaseline: draft.normalWinnerBaseline,
    plainBest: draft.plainBest,
    plainBestWithEvents: draft.plainBestWithEvents,

    comboStatus:
      found === "failed" ? "failed" : found === null ? "pending" : "done",
    nodesUsed: result?.nodesUsed ?? 0,
  };
};

export const analyzeEvents = (
  avgMonthly: number,
  events: readonly UsageEvent[],
  ctx: PlanContext,
  steadyWinner: Evaluation | null,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): EventAnalysis => {
  const draft = prepareEventAnalysis(
    avgMonthly,
    events,
    ctx,
    steadyWinner,
    groups,
  );
  return finishEventAnalysis(
    draft,
    searchEventCombo(draft, ctx, groups),
    ctx,
    groups,
  );
};
