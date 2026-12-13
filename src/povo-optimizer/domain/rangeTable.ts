/**
 * 月平均ごとの最適レンジ表とグラフの系列。いずれも結論と同じ定常値の評価器（の一覧）を使う。
 */

import { PRIME_STANDALONE_ANNUAL_JPY } from "../consts/catalog";
import {
  RANGE_TABLE_FROM_TENTHS,
  RANGE_TABLE_TO_TENTHS,
} from "../consts/model";
import { dailyOf } from "./conversions";
import { repeatSteady } from "./steady";
import type { RollingTopping } from "./types";
import type { GridPoint } from "./winnerGrid";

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

/** 0.1GB 刻みで、買い方の系統が同じ範囲をまとめる。 */
export const buildRangeTable = (grid: readonly GridPoint[]): RangeRow[] => {
  const rows: RangeRow[] = [];
  for (const point of grid) {
    if (point.hundredths % 10 !== 0) continue;
    const tenths = point.hundredths / 10;
    if (tenths < RANGE_TABLE_FROM_TENTHS || tenths > RANGE_TABLE_TO_TENTHS) {
      continue;
    }
    const { winner } = point;
    const fillName =
      winner.kind !== "repeat" && winner.fillUsed && winner.fill
        ? winner.fill.name
        : null;
    const last = rows[rows.length - 1];
    if (last && last.familyKey === winner.familyKey) {
      last.toGb = point.avg;
      last.costTo = winner.annualCost;
      if (fillName && !last.fillNames.includes(fillName)) {
        last.fillNames.push(fillName);
      }
    } else {
      rows.push({
        fromGb: point.avg,
        toGb: point.avg,
        familyKey: winner.familyKey,
        familyLabel: winner.familyLabel,
        fillNames: fillName ? [fillName] : [],
        costFrom: winner.annualCost,
        costTo: winner.annualCost,
      });
    }
  }
  return rows;
};

export type ChartPoint = { avg: number; cost: number };
export type ChartSeries = {
  id: string;
  label: string;
  points: ChartPoint[];
};

/** グラフの横軸（月平均）の点。0.2GB 刻み（グリッドと同じ 0.01GB 単位の整数で持つ）。 */
export const chartHundredths = (maxGb: number): number[] => {
  const points: number[] = [];
  for (let h = 20; h <= Math.round(maxGb * 100); h += 20) points.push(h);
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
        repeatSteady(topping, dailyOf(h / 100)).cost +
        (primeRequired ? PRIME_STANDALONE_ANNUAL_JPY : 0),
    })),
  }));

/** 全戦略の最安（結論と同じ評価）。 */
export const envelopeSeries = (
  grid: readonly GridPoint[],
  hundredths: readonly number[],
): ChartSeries => {
  const byHundredths = new Map(grid.map((p) => [p.hundredths, p]));
  const points: ChartPoint[] = [];
  for (const h of hundredths) {
    const point = byHundredths.get(h);
    if (point) points.push({ avg: point.avg, cost: point.winner.annualCost });
  }
  return { id: "best", label: "全戦略の最安", points };
};
