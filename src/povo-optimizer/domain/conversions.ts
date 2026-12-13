import { DAYS_PER_MONTH, MONTHS_PER_YEAR } from "../consts/model";

/** 月平均（30日あたり）から年間（365日）の使用量。 */
export const annualOf = (monthlyGb: number): number =>
  monthlyGb * MONTHS_PER_YEAR;

/** 月平均（30日あたり）から1日あたりの使用量。 */
export const dailyOf = (monthlyGb: number): number =>
  monthlyGb / DAYS_PER_MONTH;

/** 年間（365日）から月平均（30日あたり）。 */
export const monthlyOfAnnual = (annualGb: number): number =>
  annualGb / MONTHS_PER_YEAR;

/** 年コスト（365日）から30日あたりのコスト。 */
export const monthlyCostOf = (annualCost: number): number =>
  annualCost / MONTHS_PER_YEAR;
