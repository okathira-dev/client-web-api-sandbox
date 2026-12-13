import { CATALOG_TOPPINGS } from "../consts/catalog";
import { dailyOf } from "./conversions";
import { evenDaily, scheduledOf, simulateDaily } from "./simulate";
import { annualBaseSteady, repeatSteady } from "./steady";
import { isRolling } from "./strategies";
import type { RollingTopping } from "./types";

const rolling = CATALOG_TOPPINGS.filter(isRolling);
const toppingOf = (id: string) =>
  rolling.find((t) => t.id === id) as RollingTopping;

/** 日次シミュレーションを長期間回した1年あたりのコスト。 */
const longRunCost = (
  years: number,
  dailyGb: number,
  fill: RollingTopping,
  base?: RollingTopping,
) => {
  const scheduled = base
    ? Array.from({ length: years }, (_, y) =>
        scheduledOf(base, y * 365, y * 365 + 365),
      )
    : [];
  return (
    simulateDaily(evenDaily(dailyGb, years * 365), { scheduled, fill }).cost /
    years
  );
};

describe("定常値の閉形式", () => {
  test("単独繰り返しは max(年間使用量 ÷ 容量, 365 ÷ 有効日数) 回", () => {
    const u = dailyOf(2.78);
    const result = repeatSteady(toppingOf("3g30"), u);
    expect(result.buys).toBeCloseTo(365 / 30, 9);
    expect(result.wasteGb).toBeCloseTo((365 / 30) * (3 - u * 30), 9);
    expect(repeatSteady(toppingOf("120g365"), dailyOf(10)).buys).toBeCloseTo(
      annualOfMonthly(10) / 120,
      9,
    );
  });

  test.each([0.5, 2.78, 7, 15, 40])(
    "単独繰り返しは長期の日次シミュレーションと一致する（月平均%sGB）",
    (avg) => {
      const u = dailyOf(avg);
      for (const topping of rolling) {
        const expected = repeatSteady(topping, u).cost;
        expect(
          Math.abs(longRunCost(30, u, topping) - expected) / expected,
        ).toBeLessThan(0.02);
      }
    },
  );

  test.each([
    ["60g365", 5.2],
    ["60g365", 8],
    ["120g365", 10.2],
    ["120g365", 12],
    ["360g365", 31],
  ])(
    "年1回の%sと補充は長期の日次シミュレーションと一致する（月平均%sGB）",
    (baseId, avg) => {
      const base = toppingOf(baseId);
      const u = dailyOf(avg);
      for (const fill of rolling) {
        const expected = annualBaseSteady(base, fill, u).cost;
        const actual = longRunCost(60, u, fill, base);
        expect(Math.abs(actual - expected) / expected).toBeLessThan(0.02);
      }
    },
  );

  test("補充の繰り越しでベースが失効する周期を数える", () => {
    // 年61GB・60GBベースに60GB（365日間）を補充：1本で約359日持つため、
    // 翌年のベースが押し出されて失効し、2年に1回の補充になる。
    const u = 61 / 365;
    const result = annualBaseSteady(
      toppingOf("60g365"),
      toppingOf("60g365"),
      u,
    );
    expect(result.fillBuys).toBeCloseTo(0.5, 9);
    expect(result.wasteGb).toBeGreaterThan(20);
  });
});

function annualOfMonthly(monthly: number) {
  return (monthly * 365) / 30;
}
