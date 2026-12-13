/**
 * イベントを反映した集計期間（365日）での比較。
 * 全戦略を残量ゼロから日次で回し直し、突発専用プランの併用案も同じ順位表に入れる。
 */

import { EVENT_RANKING_LIMIT, SPIKE_COMBO_BASE_COUNT } from "../consts/model";
import { type BuiltDaily, buildEventDaily, type UsageEvent } from "./events";
import { evenDaily } from "./simulate";
import { type SpikeCombo, spikeComboFor, spikeGroupsOf } from "./spikeCombo";
import {
  buildStrategyGroups,
  evaluateLiteral,
  type LiteralEvaluation,
  literalOfEvaluation,
  type StrategyGroup,
} from "./strategies";
import type { Evaluation, PlanContext } from "./types";

export type EventRow =
  | {
      kind: "strategy";
      evaluation: LiteralEvaluation;
      /** 同じ系統の買い方を、イベントなし（通常ペース）で回した実額。 */
      normalCost: number | null;
    }
  | { kind: "combo"; combo: SpikeCombo };

export const rowCost = (row: EventRow): number =>
  row.kind === "combo" ? row.combo.cost : row.evaluation.annualCost;
const rowBuys = (row: EventRow): number =>
  row.kind === "combo" ? row.combo.buys : row.evaluation.buysPerYear;

const compareRows = (a: EventRow, b: EventRow): number => {
  const diff = Math.round(rowCost(a)) - Math.round(rowCost(b));
  if (diff !== 0) return diff;
  return rowBuys(a) - rowBuys(b);
};

export type EventAnalysis = {
  built: BuiltDaily;
  rows: EventRow[];
  best: EventRow | null;
  combo: SpikeCombo | null;
  /** 通常時（定常値）の最適を、そのままイベント込みの期間で回した実額。 */
  normalWinner: LiteralEvaluation | null;
  /** 通常時の最適を、イベントなしの期間で回した実額。 */
  normalWinnerBaseline: LiteralEvaluation | null;
};

export const analyzeEvents = (
  avgMonthly: number,
  events: readonly UsageEvent[],
  ctx: PlanContext,
  steadyWinner: Evaluation | null,
  groups: readonly StrategyGroup[] = buildStrategyGroups(ctx),
): EventAnalysis => {
  const built = buildEventDaily(avgMonthly, events, ctx.horizonStart);
  const normalDaily = evenDaily(built.normalDailyGb, built.daily.length);
  const ranked = evaluateLiteral(built.daily, ctx, groups);
  const baseline = new Map(
    evaluateLiteral(normalDaily, ctx, groups).map((e) => [e.groupKey, e]),
  );
  const normalWinner = steadyWinner
    ? literalOfEvaluation(steadyWinner, built.daily, ctx, groups)
    : null;
  const normalWinnerBaseline = steadyWinner
    ? literalOfEvaluation(steadyWinner, normalDaily, ctx, groups)
    : null;

  const spikeGroups = spikeGroupsOf(built);
  const comboBases: LiteralEvaluation[] = ranked.slice(
    0,
    SPIKE_COMBO_BASE_COUNT,
  );
  if (normalWinner && !comboBases.some((e) => e.key === normalWinner.key)) {
    comboBases.push(normalWinner);
  }
  let combo: SpikeCombo | null = null;
  for (const base of comboBases) {
    const candidate = spikeComboFor(base, built, spikeGroups, ctx);
    if (!candidate) continue;
    if (
      !combo ||
      compareRows(
        { kind: "combo", combo: candidate },
        { kind: "combo", combo },
      ) < 0
    ) {
      combo = candidate;
    }
  }

  const rows: EventRow[] = ranked
    .slice(0, EVENT_RANKING_LIMIT)
    .map((evaluation) => ({
      kind: "strategy",
      evaluation,
      normalCost: baseline.get(evaluation.groupKey)?.annualCost ?? null,
    }));
  if (combo) rows.push({ kind: "combo", combo });
  rows.sort(compareRows);
  const limited = rows.slice(0, EVENT_RANKING_LIMIT);

  return {
    built,
    rows: limited,
    best: limited[0] ?? null,
    combo,
    normalWinner,
    normalWinnerBaseline,
  };
};
