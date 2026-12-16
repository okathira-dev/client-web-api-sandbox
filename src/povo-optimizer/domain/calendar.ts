/**
 * サブスク型トッピングの自動購入日（暦月）。
 *
 * povoの規定：購入した翌月の同じ日付に自動購入する。購入日が29〜31日なら次回は翌々月1日、
 * 以後は毎月1日。各回のデータは次回自動購入日の前日23:59まで使える。
 * したがって1回分のバケットは「配信日から次回配信日の前日まで」で、長さは28〜34日になる。
 */

import { dayNumberOf, dayNumberOfParts, parseIsoDate } from "../utils/date";

/**
 * 開始日に初回を購入したときの、配信日のオフセット（開始日＝0）を count 件返す。
 * 不正な日付なら空配列。
 */
export const subscriptionDeliveryOffsets = (
  startIso: string,
  count: number,
): number[] => {
  const start = parseIsoDate(startIso);
  const startDay = dayNumberOf(startIso);
  if (!start || startDay === null || count <= 0) return [];
  const offsets = [0];
  // 29〜31日に始めた場合は翌々月から毎月1日になる。
  const fromFirst = start.day >= 29;
  for (let k = 1; offsets.length < count; k++) {
    const monthIndex = start.month - 1 + (fromFirst ? k + 1 : k);
    const year = start.year + Math.floor(monthIndex / 12);
    const month = (monthIndex % 12) + 1;
    const day = fromFirst ? 1 : start.day;
    offsets.push(dayNumberOfParts({ year, month, day }) - startDay);
  }
  return offsets;
};

export type SubscriptionDelivery = { day: number; expiryDay: number };

/**
 * 期間 [0, horizonDays) に入る配信と、それぞれの期限（次回配信日）。
 * 最後の回の期限は期間外にはみ出してよい。
 */
export const subscriptionDeliveriesWithin = (
  startIso: string,
  horizonDays: number,
): SubscriptionDelivery[] => {
  // 1か月は28日以上なので、horizonDays/28 + 2 件あれば期間の終わりを越える。
  const offsets = subscriptionDeliveryOffsets(
    startIso,
    Math.ceil(horizonDays / 28) + 2,
  );
  const deliveries: SubscriptionDelivery[] = [];
  for (let i = 0; i + 1 < offsets.length; i++) {
    const day = offsets[i] as number;
    if (day >= horizonDays) break;
    deliveries.push({ day, expiryDay: offsets[i + 1] as number });
  }
  return deliveries;
};

/** 先頭から count 回分の配信と、count 回目の次の配信日（＝集計の終わり）。 */
export const subscriptionDeliveriesForCount = (
  startIso: string,
  count: number,
): { deliveries: SubscriptionDelivery[]; endDay: number } => {
  const offsets = subscriptionDeliveryOffsets(startIso, count + 1);
  const deliveries: SubscriptionDelivery[] = [];
  for (let i = 0; i < count && i + 1 < offsets.length; i++) {
    deliveries.push({
      day: offsets[i] as number,
      expiryDay: offsets[i + 1] as number,
    });
  }
  return { deliveries, endDay: offsets[count] ?? 0 };
};
