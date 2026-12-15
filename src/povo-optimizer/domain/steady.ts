/**
 * 一定ペースで使い続けたときの長期平均（定常値）。1年＝365日あたりで返す。
 *
 * 単独繰り返しと「年1回のベース＋不足分」は連続時間の閉形式で求める。
 * どちらも、補充バケットは買った時点から尽きるか期限切れになるまで最優先で消費される
 * （ベースより期限が早いため）という性質を使う。
 */

import { DAYS_PER_MONTH, DAYS_PER_YEAR } from "../consts/model";
import {
  add,
  compare,
  div,
  type Exact,
  mul,
  quotient,
  sub,
  units,
  valueOfExact,
} from "./exact";
import type { RollingTopping } from "./types";

export type SteadyMetrics = {
  /** データ料金（プライム単独の年会費を含まない）。 */
  cost: number;
  buys: number;
  fillBuys: number;
  boughtGb: number;
  wasteGb: number;
  /**
   * 順位を厳密に比べるための年間の購入回数と購入量（1/3000 GB 単位、使い放題を除く）。
   * 定常値だけが持つ。365日の実額は回数が整数なので持たない。
   */
  exact?: { buys: Exact; boughtUnits: Exact };
};

const isUnlimited = (topping: { capacityGb: number }): boolean =>
  !Number.isFinite(topping.capacityGb);

/** 1本が持つ日数：容量を使い切るまでの日数と有効期間の短い方。 */
export const coverageDaysOf = (
  topping: RollingTopping,
  dailyGb: number,
): number => {
  const validity = topping.period.days;
  if (isUnlimited(topping) || dailyGb <= 0) return validity;
  return Math.min(topping.capacityGb / dailyGb, validity);
};

/** 1日あたりの使用量（1/3000 GB 単位）。月平均があれば、その十進表記から厳密に求める。 */
const rateOf = (dailyGb: number, monthly?: number): Exact =>
  monthly === undefined
    ? units(Math.max(0, dailyGb), 3000)
    : div(units(Math.max(0, monthly), 3000), DAYS_PER_MONTH);

/**
 * 単独繰り返し：尽きるか期限切れになった時点で次を買う。
 * 年間購入回数 = 365 ÷ 1本が持つ日数 = max(年間使用量 ÷ 容量, 365 ÷ 有効日数)。
 * 回数と金額は有理数で求めてから数値に直す（ちょうど 0.5 円になる年額を、浮動小数の誤差で切り捨てない）。
 */
export const repeatSteady = (
  topping: RollingTopping,
  dailyGb: number,
  monthly?: number,
): SteadyMetrics => {
  const rate = rateOf(dailyGb, monthly);
  const validity = topping.period.days;
  const limit = mul(rate, validity);
  const unlimited = isUnlimited(topping);
  const capacity = unlimited ? limit : units(topping.capacityGb, 3000);
  // 1本で使える量：容量と、有効期間に使う量の小さい方。
  const used = compare(capacity, limit) < 0 ? capacity : limit;
  const exactBuys =
    compare(used, 0) > 0
      ? div(mul(rate, DAYS_PER_YEAR), used)
      : div(DAYS_PER_YEAR, validity);
  const buys = valueOfExact(exactBuys);
  return {
    cost: valueOfExact(mul(exactBuys, topping.price)),
    buys,
    fillBuys: buys,
    boughtGb: unlimited ? 0 : valueOfExact(mul(exactBuys, capacity)) / 3000,
    wasteGb: unlimited
      ? 0
      : valueOfExact(mul(exactBuys, sub(capacity, used))) / 3000,
    exact: {
      buys: exactBuys,
      boughtUnits: unlimited ? 0 : mul(exactBuys, capacity),
    },
  };
};

/**
 * 年1回（365日ごと）に容量 C のベースを買い、尽きたら補充トッピングを買う。
 *
 * 1年のうちベースで賄えない日数を G = 365 − C ÷ 日次使用量、補充1本が持つ日数を τ とする。
 * 補充の残りは翌年の始めに先に使われ、その分ベースの消費開始が遅れる（繰り越し s 日）。
 * - τ ≤ G：繰り越しは常に G 未満でベースは失効しない。長期平均の補充回数は G ÷ τ。
 * - τ > G：補充1本で足り、繰り越しは毎年 τ − G ずつ増える。s が G に達した年は補充が不要で、
 *   代わりにベースが u·(s − G) だけ失効して繰り越しが0に戻る。
 *   K = ⌈G ÷ (τ − G)⌉ 年続けて1本買い、1年買わない周期になるため、平均は K ÷ (K + 1)。
 */
export const annualBaseSteady = (
  base: { capacityGb: number; price: number },
  fill: RollingTopping,
  dailyGb: number,
  monthly?: number,
): SteadyMetrics => {
  // G と τ に共通の日量を掛け、時間の差が小さい場合も周期を厳密に決める。
  const rate = rateOf(dailyGb, monthly);
  const baseUnits = units(base.capacityGb, 3000);
  const gap = sub(mul(rate, DAYS_PER_YEAR), baseUnits);
  if (compare(gap, 0) <= 0) {
    return {
      cost: base.price,
      buys: 1,
      fillBuys: 0,
      boughtGb: base.capacityGb,
      wasteGb: -valueOfExact(gap) / 3000,
      exact: { buys: 1, boughtUnits: baseUnits },
    };
  }
  const limit = mul(rate, fill.period.days);
  const capacity = isUnlimited(fill) ? limit : units(fill.capacityGb, 3000);
  const supply = compare(capacity, limit) < 0 ? capacity : limit;
  const surplus = sub(supply, gap);
  let exactFillBuys: Exact;
  let baseWasteGb: number;
  if (compare(surplus, 0) <= 0) {
    exactFillBuys = div(gap, supply);
    baseWasteGb = 0;
  } else {
    const q = quotient(gap, surplus);
    const k = compare(mul(q, surplus), gap) < 0 ? q + 1 : q;
    exactFillBuys = div(k, k + 1);
    baseWasteGb = valueOfExact(sub(mul(k, surplus), gap)) / 3000 / (k + 1);
  }
  const fillBuys = valueOfExact(exactFillBuys);
  const unlimited = isUnlimited(fill);
  const fillWasteGb = unlimited
    ? 0
    : (fillBuys * valueOfExact(sub(capacity, supply))) / 3000;
  return {
    // 金額は有理数のまま足してから数値に直す（ちょうど 0.5 円の年額を誤差で切り捨てない）。
    cost: valueOfExact(add(base.price, mul(exactFillBuys, fill.price))),
    buys: 1 + fillBuys,
    fillBuys,
    boughtGb: base.capacityGb + (unlimited ? 0 : fillBuys * fill.capacityGb),
    wasteGb: Math.max(0, baseWasteGb) + fillWasteGb,
    exact: {
      buys: add(1, exactFillBuys),
      boughtUnits: unlimited
        ? baseUnits
        : add(baseUnits, mul(exactFillBuys, capacity)),
    },
  };
};

/**
 * 補充回数の下限：不足量 ÷ 補充1本で使える最大量。
 * サブスクの定常値（シミュレーション）を省略してよいかの判定に使う。
 */
export const fillBuysLowerBound = (
  shortageGb: number,
  fill: RollingTopping,
  dailyGb: number,
): number => {
  if (shortageGb <= 0) return 0;
  const perBuy = dailyGb * coverageDaysOf(fill, dailyGb);
  return perBuy > 0 ? shortageGb / perBuy : Number.POSITIVE_INFINITY;
};
