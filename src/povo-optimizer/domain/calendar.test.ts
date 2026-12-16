import {
  subscriptionDeliveriesForCount,
  subscriptionDeliveriesWithin,
  subscriptionDeliveryOffsets,
} from "./calendar";

describe("サブスクの自動購入日（暦月）", () => {
  test("1〜28日に始めたら毎月同じ日", () => {
    // 2027-01-15 → 2/15（31日後）→ 3/15（28日後）
    expect(subscriptionDeliveryOffsets("2027-01-15", 3)).toEqual([0, 31, 59]);
  });

  test("29〜31日に始めたら翌々月1日、以後は毎月1日", () => {
    // 2027-01-31 → 3/1（29日後）→ 4/1
    expect(subscriptionDeliveryOffsets("2027-01-31", 3)).toEqual([0, 29, 60]);
    // 2026-12-29 → 2027-02-01（34日後）
    expect(subscriptionDeliveryOffsets("2026-12-29", 2)).toEqual([0, 34]);
  });

  test("集計期間の365日には12回入り、最後の回の期限は次回の配信日", () => {
    const deliveries = subscriptionDeliveriesWithin("2026-12-01", 365);
    expect(deliveries).toHaveLength(12);
    expect(deliveries[0]).toEqual({ day: 0, expiryDay: 31 });
    expect(deliveries[11]?.expiryDay).toBe(365);
  });

  test("4年分は48回で、閏年を含めて1461日", () => {
    const { deliveries, endDay } = subscriptionDeliveriesForCount(
      "2026-12-01",
      48,
    );
    expect(deliveries).toHaveLength(48);
    expect(endDay).toBe(1461);
  });
});
