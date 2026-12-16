import { buildEventDaily, coverageOf, type UsageEvent } from "./events";

const event = (overrides: Partial<UsageEvent>): UsageEvent => ({
  id: "e",
  label: "e",
  start: "2026-12-01",
  days: 1,
  mode: "extra",
  totalGb: 1,
  ...overrides,
});

describe("突発利用イベント", () => {
  test("集計期間からはみ出す日は切り捨て、何日反映したかを返す", () => {
    expect(
      coverageOf(event({ start: "2027-11-25", days: 10 }), "2026-12-01"),
    ).toEqual({
      fromIndex: 359,
      toIndex: 364,
      coveredDays: 6,
    });
    expect(
      coverageOf(event({ start: "2026-11-20", days: 5 }), "2026-12-01")
        .coveredDays,
    ).toBe(0);
  });

  test("追加は積み重ね、合計指定は後のイベントで上書きする", () => {
    const built = buildEventDaily(
      3,
      [
        event({ totalGb: 2 }),
        event({ totalGb: 1 }),
        event({ start: "2026-12-02", mode: "total", totalGb: 0 }),
      ],
      "2026-12-01",
    );
    expect(built.daily[0]).toBeCloseTo(0.1 + 3, 9);
    expect(built.daily[1]).toBe(0);
    expect(built.deltaGb).toBeCloseTo(3 - 0.1, 9);
  });
});
test("日量や月量の入力から求めた期間合計を、日数を変えても正確に保つ", () => {
  const built = buildEventDaily(
    0,
    [
      event({
        days: 1,
        totalGb: 0.1 * 3,
        source: { value: 0.1, days: 3, period: 1 },
      }),
      event({
        days: 1,
        totalGb: (1 / 30) * 3,
        source: { value: 1, days: 3, period: 30 },
      }),
    ],
    "2026-12-01",
  );
  expect(built.exact.daily[0]).toBe(1200);
});
