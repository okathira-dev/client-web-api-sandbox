/**
 * 月平均ごとの最適の一覧（consts/winnerTable.ts）を作る。generateWinnerTable.ts から Vite 経由で読み込む。
 *
 * 開始日は、サブスクの配信日の並びを通して定常値に効く。並びは開始日の月日と閏年の位置で決まり、
 * 4年で一巡するので、4年分の日付から並びを集め、並びごとに一覧を作る。
 */

import { CATALOG_TOPPINGS, PRIME_BUNDLES } from "../consts/catalog";
import { AVG_MONTHLY_MAX_GB, WINNER_TABLE_MAX_GB } from "../consts/model";
import { createSteadyEvaluator } from "../domain/strategies";
import type { PlanContext } from "../domain/types";
import {
  runsOf,
  scheduleKeyOf,
  type WinnerTableData,
  winnerTableInputsOf,
} from "../domain/winnerTable";
import { dayNumberOfParts, isoOfDayNumber } from "../utils/date";

/** 配信日の並びを集める4年（閏年を1回含む）と、並びが一巡していることを確かめる次の年。 */
const ENUMERATED_YEARS = [2026, 2027, 2028, 2029] as const;
const CHECK_YEAR = 2030;

export const standardContextOf = (horizonStart: string): PlanContext => ({
  toppings: CATALOG_TOPPINGS,
  bundles: PRIME_BUNDLES,
  prime: { required: false },
  horizonStart,
});

const datesOfYear = (year: number): string[] => {
  const dates: string[] = [];
  const first = dayNumberOfParts({ year, month: 1, day: 1 });
  const next = dayNumberOfParts({ year: year + 1, month: 1, day: 1 });
  for (let day = first; day < next; day++) dates.push(isoOfDayNumber(day));
  return dates;
};

export const buildWinnerTableData = (
  log: (message: string) => void = () => {},
): WinnerTableData => {
  // 配信日の並びごとの代表の日付。
  const representatives = new Map<string, string>();
  for (const year of ENUMERATED_YEARS) {
    for (const iso of datesOfYear(year)) {
      const key = scheduleKeyOf(iso);
      if (!representatives.has(key)) representatives.set(key, iso);
    }
  }
  for (const iso of datesOfYear(CHECK_YEAR)) {
    if (!representatives.has(scheduleKeyOf(iso))) {
      throw new Error(`${iso} の配信日の並びが4年分の中にない`);
    }
  }

  const maxHundredths = Math.round(WINNER_TABLE_MAX_GB * 100);
  const sameUpToHundredths = Math.round(AVG_MONTHLY_MAX_GB * 100);
  const keys: string[] = [];
  const indexOfKey = new Map<string, number>();
  const keyIndexOf = (key: string) => {
    let index = indexOfKey.get(key);
    if (index === undefined) {
      index = keys.length;
      keys.push(key);
      indexOfKey.set(key, index);
    }
    return index;
  };

  // 点ごとの key の並びが同じ配信日の並びをまとめる。
  const patterns = new Map<string, { points: number[]; schedules: string[] }>();
  let done = 0;
  for (const [schedule, iso] of representatives) {
    const evaluate = createSteadyEvaluator(standardContextOf(iso));
    const points: number[] = [0];
    for (let h = 1; h <= maxHundredths; h++) {
      const winner = evaluate(h / 100, { winnerOnly: true })[0];
      if (!winner) throw new Error(`${iso} の ${h / 100}GB に評価がない`);
      points.push(keyIndexOf(winner.key));
    }
    // 一覧より上は、入力の上限まで最後の買い方（補充トッピングも含めて）のままであることを確かめる。
    const lastKey = keys[points[maxHundredths] as number];
    for (let h = maxHundredths + 1; h <= sameUpToHundredths; h++) {
      const winner = evaluate(h / 100, { winnerOnly: true })[0];
      if (winner?.key !== lastKey) {
        throw new Error(
          `${iso} の ${h / 100}GB で最安が ${lastKey} から ${winner?.key} に変わる。WINNER_TABLE_MAX_GB を見直す`,
        );
      }
    }
    const signature = points.join(",");
    const pattern = patterns.get(signature);
    if (pattern) pattern.schedules.push(schedule);
    else patterns.set(signature, { points, schedules: [schedule] });
    done++;
    if (done % 10 === 0 || done === representatives.size) {
      log(
        `配信日の並び ${done}/${representatives.size}（一覧の種類 ${patterns.size}）`,
      );
    }
  }

  // 並びの数がいちばん多い一覧を base にし、ほかは base と違う範囲だけを持つ。
  const ordered = [...patterns.values()].sort(
    (a, b) => b.schedules.length - a.schedules.length,
  );
  const [base, ...others] = ordered;
  if (!base) throw new Error("一覧がない");
  const schedules: Record<string, number> = {};
  for (const schedule of base.schedules) schedules[schedule] = 0;
  const patches = others.map((pattern, i) => {
    let from = 0;
    let to = 0;
    for (let h = 1; h <= maxHundredths; h++) {
      if (pattern.points[h] === base.points[h]) continue;
      if (from === 0) from = h;
      to = h;
    }
    for (const schedule of pattern.schedules) schedules[schedule] = i + 1;
    return { from, to, runs: runsOf(pattern.points, from, to) };
  });
  // 指紋の順に並べ、生成のたびに同じ並びになるようにする。
  const sortedSchedules = Object.fromEntries(
    Object.entries(schedules).sort(([a], [b]) => (a < b ? -1 : 1)),
  );

  return {
    inputs: winnerTableInputsOf(CATALOG_TOPPINGS, PRIME_BUNDLES),
    maxHundredths,
    sameUpToHundredths,
    keys,
    base: runsOf(base.points, 1, maxHundredths),
    patches,
    schedules: sortedSchedules,
  };
};

export const moduleTextOf = (data: WinnerTableData): string =>
  [
    "/**",
    " * 月平均ごとの最適の一覧（標準トッピングだけ・プライム不要）。",
    " * npm run povo:table で生成する。手で編集しない。",
    " */",
    "",
    'import type { WinnerTableData } from "../domain/winnerTable";',
    "",
    `export const WINNER_TABLE: WinnerTableData = ${JSON.stringify(data)};`,
    "",
  ].join("\n");
