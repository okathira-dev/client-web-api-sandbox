/**
 * 月平均 0.1〜200GB を 0.05GB 刻みで評価した最適の一覧。
 * 条件（プライム・追加トッピング・開始日）が変わったときだけ作り直し、
 * 切り替わりの目安・レンジ表・グラフの最安線はここから読む。どれも結論と同じ評価器の値。
 */

import {
  AVG_MONTHLY_MAX_GB,
  AVG_MONTHLY_MIN_GB,
  SWITCH_SCAN_STEP_GB,
} from "../consts/model";
import type { SteadyEvaluator } from "./strategies";
import type { Evaluation } from "./types";

export type GridPoint = {
  /** 0.01GB 単位の整数。小数の誤差を避けるため。 */
  hundredths: number;
  avg: number;
  winner: Evaluation;
};

export const buildWinnerGrid = (evaluate: SteadyEvaluator): GridPoint[] => {
  const step = Math.round(SWITCH_SCAN_STEP_GB * 100);
  const from = Math.round(AVG_MONTHLY_MIN_GB * 100);
  const to = Math.round(AVG_MONTHLY_MAX_GB * 100);
  const points: GridPoint[] = [];
  for (let hundredths = from; hundredths <= to; hundredths += step) {
    const avg = hundredths / 100;
    const winner = evaluate(avg, { winnerOnly: true })[0];
    if (winner) points.push({ hundredths, avg, winner });
  }
  return points;
};
