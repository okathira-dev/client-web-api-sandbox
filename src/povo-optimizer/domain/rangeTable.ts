/**
 * 月平均ごとの最適レンジ表とグラフの系列。
 * どの月平均でどの買い方が最安かは、生成済みの一覧（winnerTable）から読む。
 * 金額は、その買い方だけを結論と同じ定常値の評価器で計算する（一覧そのものは作らない）。
 */

import { PRIME_STANDALONE_ANNUAL_JPY } from "../consts/catalog";
import { CHART_STEP_GB } from "../consts/model";
import { dailyOf } from "./conversions";
import { repeatSteady } from "./steady";
import type { SteadyEvaluator } from "./strategies";
import type { Evaluation, RollingTopping } from "./types";
import type { WinnerSegment, WinnerTable } from "./winnerTable";

/** 一覧の区間の買い方を、月平均 hundredths/100 で評価する。 */
const evaluateKeyAt = (
  evaluate: SteadyEvaluator,
  key: string,
  hundredths: number,
): Evaluation => {
  const evaluation = evaluate(hundredths / 100, { key })[0];
  if (!evaluation) {
    throw new Error(`${key} を月平均 ${hundredths / 100}GB で評価できない`);
  }
  return evaluation;
};

export type RangeRow = {
  fromGb: number;
  toGb: number;
  familyKey: string;
  familyLabel: string;
  /** この範囲で最安になる補充トッピング（月平均の小さい順、重複なし）。 */
  fillNames: string[];
  costFrom: number;
  costTo: number;
};

/** 一覧の区間を、買い方の系統が同じ範囲にまとめる。最後の行は一覧より上の確かめた範囲まで延ばす。 */
export const buildRangeTable = (
  table: WinnerTable,
  evaluate: SteadyEvaluator,
): RangeRow[] => {
  const rows: RangeRow[] = [];
  const { segments } = table;
  segments.forEach((segment, i) => {
    const to =
      i === segments.length - 1
        ? Math.round(table.sameUpToGb * 100)
        : segment.to;
    const first = evaluateKeyAt(evaluate, segment.key, segment.from);
    const fillName =
      first.kind !== "repeat" && first.fillUsed && first.fill
        ? first.fill.name
        : null;
    const costTo = evaluateKeyAt(evaluate, segment.key, to).annualCost;
    const last = rows[rows.length - 1];
    if (last && last.familyKey === segment.familyKey) {
      last.toGb = to / 100;
      last.costTo = costTo;
      if (fillName && !last.fillNames.includes(fillName)) {
        last.fillNames.push(fillName);
      }
    } else {
      rows.push({
        fromGb: segment.from / 100,
        toGb: to / 100,
        familyKey: segment.familyKey,
        familyLabel: first.familyLabel,
        fillNames: fillName ? [fillName] : [],
        costFrom: first.annualCost,
        costTo,
      });
    }
  });
  return rows;
};

export type ChartPoint = { avg: number; cost: number };
export type ChartSeries = {
  id: string;
  label: string;
  points: ChartPoint[];
};

/** グラフの横軸（月平均）の点。0.01GB と、そこから CHART_STEP_GB 刻み（0.01GB 単位の整数で持つ）。 */
export const chartHundredths = (maxGb: number): number[] => {
  const step = Math.round(CHART_STEP_GB * 100);
  const points = [1];
  for (let h = step; h <= Math.round(maxGb * 100); h += step) points.push(h);
  return points;
};

/** 単独繰り返しの年コスト。プライムが必要なら単独加入の年会費を足す。 */
export const repeatSeries = (
  toppings: readonly RollingTopping[],
  hundredths: readonly number[],
  primeRequired: boolean,
): ChartSeries[] =>
  toppings.map((topping) => ({
    id: topping.id,
    label: topping.name,
    points: hundredths.map((h) => ({
      avg: h / 100,
      cost:
        repeatSteady(topping, dailyOf(h / 100), h / 100).cost +
        (primeRequired ? PRIME_STANDALONE_ANNUAL_JPY : 0),
    })),
  }));

/** hundredths を含む区間。segments は月平均の小さい順で隙間がない。 */
const segmentAt = (
  segments: readonly WinnerSegment[],
  hundredths: number,
): WinnerSegment | null => {
  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const segment = segments[mid] as WinnerSegment;
    if (hundredths < segment.from) high = mid - 1;
    else if (hundredths > segment.to) low = mid + 1;
    else return segment;
  }
  return null;
};

/**
 * 全戦略の最安（結論と同じ評価）。グラフの刻みの点に加え、最安の買い方が変わる前後の点も通る
 * （刻みより狭い範囲でだけ最安になる買い方も線に出す）。
 */
export const envelopeSeries = (
  table: WinnerTable,
  evaluate: SteadyEvaluator,
  hundredths: readonly number[],
): ChartSeries => {
  const max = hundredths[hundredths.length - 1] ?? 0;
  const all = new Set(hundredths);
  for (const segment of table.segments) {
    if (segment.from <= max) all.add(segment.from);
    if (segment.to <= max) all.add(segment.to);
  }
  const points: ChartPoint[] = [];
  for (const h of [...all].sort((a, b) => a - b)) {
    const segment = segmentAt(table.segments, h);
    if (!segment) continue;
    points.push({
      avg: h / 100,
      cost: evaluateKeyAt(evaluate, segment.key, h).annualCost,
    });
  }
  return { id: "best", label: "全戦略の最安", points };
};

export type SwitchMarker = {
  /** この月平均から、最安の買い方の系統が変わる。 */
  avg: number;
  cost: number;
  familyLabel: string;
};

/** 最安の買い方の系統が変わる点（maxGb 以下）。 */
export const switchMarkersOf = (
  table: WinnerTable,
  evaluate: SteadyEvaluator,
  maxGb: number,
): SwitchMarker[] => {
  const markers: SwitchMarker[] = [];
  const { segments } = table;
  for (let i = 1; i < segments.length; i++) {
    const segment = segments[i] as WinnerSegment;
    if (segment.from > Math.round(maxGb * 100)) break;
    if (segment.familyKey === segments[i - 1]?.familyKey) continue;
    const evaluation = evaluateKeyAt(evaluate, segment.key, segment.from);
    markers.push({
      avg: segment.from / 100,
      cost: evaluation.annualCost,
      familyLabel: evaluation.familyLabel,
    });
  }
  return markers;
};
