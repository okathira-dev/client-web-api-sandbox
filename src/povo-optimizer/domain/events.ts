/**
 * 突発利用イベント。開始日＋日数の連続期間に、使用量を足す（extra）か置き換える（total）。
 * 反映するのは集計期間（開始日から365日間）に入る日だけで、はみ出す分は切り捨てる。
 */

import { DAYS_PER_MONTH, HORIZON_DAYS } from "../consts/model";
import { diffDaysIso } from "../utils/date";
import { annualOf, dailyOf } from "./conversions";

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
};

export type EventCoverage = {
  /** 集計期間の何日目から（範囲外なら null）。 */
  fromIndex: number | null;
  toIndex: number | null;
  coveredDays: number;
};

export const perDayOf = (event: Pick<UsageEvent, "totalGb" | "days">) =>
  event.totalGb / Math.max(event.days, 1);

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
  const to = Math.min(horizonDays - 1, offset + event.days - 1);
  if (to < from) return { fromIndex: null, toIndex: null, coveredDays: 0 };
  return { fromIndex: from, toIndex: to, coveredDays: to - from + 1 };
};

export type BuiltDaily = {
  daily: number[];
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
  const applied: BuiltDaily["applied"] = [];
  for (const event of events) {
    const coverage = coverageOf(event, horizonStart, horizonDays);
    applied.push({ event, coverage });
    if (coverage.fromIndex === null || coverage.toIndex === null) continue;
    const perDay = perDayOf(event);
    for (let i = coverage.fromIndex; i <= coverage.toIndex; i++) {
      daily[i] =
        event.mode === "extra" ? (daily[i] as number) + perDay : perDay;
    }
  }
  const totalGb = daily.reduce((sum, v) => sum + v, 0);
  return {
    daily,
    normalDailyGb,
    totalGb,
    deltaGb: totalGb - annualOf(avgMonthly) * (horizonDays / 365),
    applied,
  };
};
