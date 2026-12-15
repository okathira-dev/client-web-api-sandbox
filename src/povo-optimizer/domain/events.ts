/**
 * 突発利用イベント。開始日＋日数の連続期間に、使用量を足す（extra）か置き換える（total）。
 * 反映するのは集計期間（開始日から365日間）に入る日だけで、はみ出す分は切り捨てる。
 */

import {
  DAYS_PER_MONTH,
  EVENT_MAX_DAYS,
  EVENT_MAX_TOTAL_GB,
  EVENT_MIN_DAYS,
  HORIZON_DAYS,
} from "../consts/model";
import { diffDaysIso } from "../utils/date";
import { annualOf, dailyOf } from "./conversions";
import { add, compare, div, type Exact, mul, scaleOf, units } from "./exact";

export type EventMode = "extra" | "total";

export type UsageEvent = {
  id: string;
  label: string;
  /** YYYY-MM-DD */
  start: string;
  days: number;
  mode: EventMode;
  /** 期間合計（GB）。 */
  totalGb: number;
  /** 日量・月量の入力値と入力時の日数。日数の変更後も元の期間合計を保つ。 */
  source?: { value: number; days: number; period: number };
};

export type EventCoverage = {
  /** 集計期間の何日目から（範囲外なら null）。 */
  fromIndex: number | null;
  toIndex: number | null;
  coveredDays: number;
};

/** 期間合計を入力の範囲（0〜上限）に収める。数値でなければ0。 */
export const clampEventTotalGb = (totalGb: number): number =>
  Number.isFinite(totalGb)
    ? Math.min(Math.max(totalGb, 0), EVENT_MAX_TOTAL_GB)
    : 0;

/** 日数を入力の範囲の整数に収める。 */
export const clampEventDays = (days: number): number =>
  Number.isFinite(days)
    ? Math.min(Math.max(Math.round(days), EVENT_MIN_DAYS), EVENT_MAX_DAYS)
    : EVENT_MIN_DAYS;

export const perDayOf = (event: Pick<UsageEvent, "totalGb" | "days">) =>
  clampEventTotalGb(event.totalGb) / clampEventDays(event.days);

export const monthlyEquivalentOf = (
  event: Pick<UsageEvent, "totalGb" | "days">,
) => perDayOf(event) * DAYS_PER_MONTH;

export const coverageOf = (
  event: Pick<UsageEvent, "start" | "days">,
  horizonStart: string,
  horizonDays: number = HORIZON_DAYS,
): EventCoverage => {
  const offset = diffDaysIso(horizonStart, event.start);
  if (offset === null)
    return { fromIndex: null, toIndex: null, coveredDays: 0 };
  const from = Math.max(0, offset);
  const to = Math.min(horizonDays - 1, offset + clampEventDays(event.days) - 1);
  if (to < from) return { fromIndex: null, toIndex: null, coveredDays: 0 };
  return { fromIndex: from, toIndex: to, coveredDays: to - from + 1 };
};

export type BuiltDaily = {
  daily: number[];
  /** 日ごとの使用量の厳密な値（1 GB を scale 単位とする）。normal は普段の1日分。 */
  exact: { scale: number; normal: Exact; daily: Exact[] };
  normalDailyGb: number;
  totalGb: number;
  /** 通常ペースの1年（365日）との差。 */
  deltaGb: number;
  applied: { event: UsageEvent; coverage: EventCoverage }[];
};

/** 追加は積み重ね、合計指定は後のイベントが上書きする（追加した順に適用）。 */
export const buildEventDaily = (
  avgMonthly: number,
  events: readonly UsageEvent[],
  horizonStart: string,
  horizonDays: number = HORIZON_DAYS,
): BuiltDaily => {
  const normalDailyGb = dailyOf(avgMonthly);
  const daily = new Array<number>(horizonDays).fill(normalDailyGb);
  const scale = scaleOf(events.map((e) => clampEventDays(e.days)));
  const normal = div(units(avgMonthly, scale), DAYS_PER_MONTH);
  const exact = {
    scale,
    normal,
    daily: new Array<Exact>(horizonDays).fill(normal),
  };
  const applied: BuiltDaily["applied"] = [];
  for (const event of events) {
    const coverage = coverageOf(event, horizonStart, horizonDays);
    applied.push({ event, coverage });
    if (coverage.fromIndex === null || coverage.toIndex === null) continue;
    const perDay = perDayOf(event);
    const source = event.source;
    const total = source
      ? div(mul(units(source.value, scale), source.days), source.period)
      : units(clampEventTotalGb(event.totalGb), scale);
    const max = units(EVENT_MAX_TOTAL_GB, scale);
    const amount = div(
      compare(total, max) > 0 ? max : total,
      clampEventDays(event.days),
    );
    for (let i = coverage.fromIndex; i <= coverage.toIndex; i++) {
      exact.daily[i] =
        event.mode === "extra" ? add(exact.daily[i] as Exact, amount) : amount;
      daily[i] =
        event.mode === "extra" ? (daily[i] as number) + perDay : perDay;
    }
  }
  const totalGb = daily.reduce((sum, v) => sum + v, 0);
  return {
    daily,
    exact,
    normalDailyGb,
    totalGb,
    deltaGb: totalGb - annualOf(avgMonthly) * (horizonDays / 365),
    applied,
  };
};
