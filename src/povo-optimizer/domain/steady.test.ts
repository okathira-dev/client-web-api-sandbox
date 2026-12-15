import { CATALOG_TOPPINGS } from "../consts/catalog";
import { dailyOf } from "./conversions";
import { evenProfile, scheduledOf, simulate } from "./simulate";
import { annualBaseSteady, repeatSteady } from "./steady";
import { isRolling } from "./strategies";
import type { RollingTopping } from "./types";

const rolling = CATALOG_TOPPINGS.filter(isRolling);
const toppingOf = (id: string) =>
  rolling.find((t) => t.id === id) as RollingTopping;

/** シミュレーションを長期間回した1年（365日）あたりのコスト。 */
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
    simulate(evenProfile(dailyGb, years * 365), { scheduled, fill }).cost /
    years
  );
};

/** 長期平均の誤差：周期の端数による1本分の代金を年数で割った分まで許す。 */
const expectLongRunMatch = (
  actual: number,
  expected: number,
  fillPrice: number,
  years: number,
) => {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(
    fillPrice / years + 1e-6,
  );
};

describe("定常値の閉形式", () => {
  test("単独繰り返しは max(年間使用量 ÷ 容量, 365 ÷ 有効日数) 回", () => {
    const u = dailyOf(2.78);
    const result = repeatSteady(toppingOf("3g30"), u);
    expect(result.buys).toBeCloseTo(365 / 30, 9);
    expect(result.wasteGb).toBeCloseTo((365 / 30) * (3 - u * 30), 9);
    expect(repeatSteady(toppingOf("120g365"), dailyOf(10)).buys).toBeCloseTo(
      (10 * 365) / 30 / 120,
      9,
    );
  });

  test.each([0.5, 2.78, 7, 15, 40])(
    "単独繰り返しは長期のシミュレーションと一致する（月平均%sGB）",
    (avg) => {
      const u = dailyOf(avg);
      const years = 60;
      for (const topping of rolling) {
        expectLongRunMatch(
          longRunCost(years, u, topping),
          repeatSteady(topping, u).cost,
          topping.price,
          years,
        );
      }
    },
  );

  test.each([
    ["60g365", 5.2],
    ["60g365", 8],
    ["120g365", 10.2],
    ["120g365", 12],
    ["120g365", 19.71],
    ["360g365", 31],
  ])(
    "年1回の%sと補充は長期のシミュレーションと一致する（月平均%sGB）",
    (baseId, avg) => {
      const base = toppingOf(baseId);
      const u = dailyOf(avg);
      const years = 120;
      for (const fill of rolling) {
        expectLongRunMatch(
          longRunCost(years, u, fill, base),
          annualBaseSteady(base, fill, u).cost,
          fill.price,
          years,
        );
      }
    },
  );

  test("周期の境目でも閉形式とシミュレーションが一致する（120GB＋1.32TBの補充、月平均19.71GB）", () => {
    // 日単位で離散化していたときは +15.9% ずれていた組み合わせ。
    const u = dailyOf(19.71);
    const expected = annualBaseSteady(
      toppingOf("120g365"),
      toppingOf("1320g365"),
      u,
    ).cost;
    expect(Math.round(expected)).toBe(41220);
    expect(
      Math.round(
        longRunCost(40, u, toppingOf("1320g365"), toppingOf("120g365")),
      ),
    ).toBe(41220);
  });

  test("有効期間1日・容量有限のトッピングも、購入時から24時間で数えれば閉形式と一致する", () => {
    // 0.3GB・1日間を月平均10GBで使うと1本0.9日もつ。日の始めにまとめて買う数え方では倍の730回になっていた。
    const topping: RollingTopping = {
      id: "c",
      name: "c",
      capacityGb: 0.3,
      period: { kind: "days", days: 1 },
      price: 30,
      origin: "custom",
    };
    const u = dailyOf(10);
    const steady = repeatSteady(topping, u);
    expect(steady.buys).toBeCloseTo(405.56, 2);
    const literal = simulate(evenProfile(u, 365), {
      scheduled: [],
      fill: topping,
    });
    expect(literal.buys).toBe(406);
    expectLongRunMatch(longRunCost(30, u, topping), steady.cost, 30, 30);
  });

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

test("月39.45GBで補充の余りがちょうど不足量に達した年は買い足さない", () => {
  const metrics = annualBaseSteady(
    toppingOf("120g365"),
    toppingOf("360g365"),
    dailyOf(39.45),
    39.45,
  );
  // 年479.975GB、不足359.975GB、1回ごとに0.025GB繰り越す。
  expect(metrics.fillBuys).toBe(14399 / 14400);
});
