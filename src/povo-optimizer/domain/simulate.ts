/**
 * 日次シミュレーション（統一バケットモデル）。
 *
 * 1回の購入は「残量（GB、使い放題は Infinity）」と「期限（日）」だけを持つバケット。
 * - 期限を迎えたバケットの残量は失効として数える（使い放題は集計から除く）。
 * - 予定された購入（年1回のベース、サブスクの配信、突発用の追加バケット）はその日の始めに買う。
 * - 残量の合計がその日の使用量に足りなければ、足りるまで補充トッピングを買う（ジャストインタイム）。
 * - 消費順はpovoの規定どおり、使い放題が最優先、次に期限が早いバケットから。
 *   使い放題の間は容量を消費しない。
 */

import {
  CAPACITY_EPSILON_GB,
  MAX_FILL_PURCHASES_PER_DAY,
} from "../consts/model";
import type { RollingTopping } from "./types";

export type ScheduledPurchase = {
  day: number;
  /** 期限（この日の始めに失効する）。 */
  expiryDay: number;
  capacityGb: number;
  price: number;
  toppingId: string;
};

export type SimPolicy = {
  scheduled: readonly ScheduledPurchase[];
  fill: RollingTopping | null;
};

export type SimPurchase = {
  day: number;
  toppingId: string;
  price: number;
  role: "scheduled" | "fill";
};

export type SimResult = {
  cost: number;
  buys: number;
  fillBuys: number;
  fillCost: number;
  boughtGb: number;
  wasteGb: number;
  /** 補充トッピングがなく賄えなかった量。 */
  shortageGb: number;
  purchases: SimPurchase[];
};

type Lot = { remaining: number; expiry: number; unlimited: boolean };

export const scheduledOf = (
  topping: { id: string; capacityGb: number; price: number },
  day: number,
  expiryDay: number,
): ScheduledPurchase => ({
  day,
  expiryDay,
  capacityGb: topping.capacityGb,
  price: topping.price,
  toppingId: topping.id,
});

const byConsumptionOrder = (a: Lot, b: Lot): number => {
  if (a.unlimited !== b.unlimited) return a.unlimited ? -1 : 1;
  return a.expiry - b.expiry;
};

export const simulateDaily = (
  daily: readonly number[],
  policy: SimPolicy,
): SimResult => {
  const scheduledByDay = new Map<number, ScheduledPurchase[]>();
  for (const purchase of policy.scheduled) {
    const list = scheduledByDay.get(purchase.day);
    if (list) list.push(purchase);
    else scheduledByDay.set(purchase.day, [purchase]);
  }

  const result: SimResult = {
    cost: 0,
    buys: 0,
    fillBuys: 0,
    fillCost: 0,
    boughtGb: 0,
    wasteGb: 0,
    shortageGb: 0,
    purchases: [],
  };
  let lots: Lot[] = [];

  const buy = (
    day: number,
    toppingId: string,
    capacityGb: number,
    expiry: number,
    price: number,
    role: SimPurchase["role"],
  ) => {
    const unlimited = !Number.isFinite(capacityGb);
    lots.push({ remaining: capacityGb, expiry, unlimited });
    result.cost += price;
    result.buys += 1;
    if (!unlimited) result.boughtGb += capacityGb;
    if (role === "fill") {
      result.fillBuys += 1;
      result.fillCost += price;
    }
    result.purchases.push({ day, toppingId, price, role });
  };

  const fill = policy.fill;
  for (let day = 0; day < daily.length; day++) {
    const kept: Lot[] = [];
    for (const lot of lots) {
      if (lot.expiry <= day) {
        if (!lot.unlimited) result.wasteGb += lot.remaining;
      } else {
        kept.push(lot);
      }
    }
    lots = kept;

    for (const purchase of scheduledByDay.get(day) ?? []) {
      buy(
        day,
        purchase.toppingId,
        purchase.capacityGb,
        purchase.expiryDay,
        purchase.price,
        "scheduled",
      );
    }

    const need = daily[day] ?? 0;
    let total = 0;
    for (const lot of lots) total += lot.remaining;
    let guard = 0;
    while (total < need - CAPACITY_EPSILON_GB) {
      if (!fill || guard >= MAX_FILL_PURCHASES_PER_DAY) {
        result.shortageGb += need - total;
        break;
      }
      buy(
        day,
        fill.id,
        fill.capacityGb,
        day + fill.period.days,
        fill.price,
        "fill",
      );
      total += fill.capacityGb;
      guard += 1;
    }

    lots.sort(byConsumptionOrder);
    let rest = need;
    for (const lot of lots) {
      if (rest <= CAPACITY_EPSILON_GB) break;
      const take = Math.min(lot.remaining, rest);
      lot.remaining -= take;
      rest -= take;
    }
    lots = lots.filter((lot) => lot.remaining > CAPACITY_EPSILON_GB);
  }
  // 集計の終わりまでに期限が来る残量は失効に数える。終わった後も使えるものは数えない。
  for (const lot of lots) {
    if (lot.expiry <= daily.length && !lot.unlimited) {
      result.wasteGb += lot.remaining;
    }
  }
  return result;
};

/** 一定ペースの日次使用量の配列。 */
export const evenDaily = (dailyGb: number, days: number): number[] =>
  new Array<number>(days).fill(dailyGb);
