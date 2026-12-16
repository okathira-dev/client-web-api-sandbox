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

describe("定常値と、周期ちょうどのシミュレーション", () => {
  /** 年平均の補充回数が N 年でちょうど整数になる最小の N（周期）。見つからなければ null。 */
  const periodOf = (fillBuys: number, limit: number): number | null => {
    for (let years = 1; years <= limit; years++) {
      const total = fillBuys * years;
      if (Math.abs(total - Math.round(total)) < 1e-9) return years;
    }
    return null;
  };

  test.each([
    4.95, 5.2, 8, 9.85, 10.2, 12, 19.71, 29.59, 31, 43.98, 108.5, 111.85,
  ])(
    "年1回＋補充は、残量ゼロから周期の年数だけ回した合計と端数なしで一致する（月平均%sGB）",
    (avg) => {
      const u = dailyOf(avg);
      let checked = 0;
      for (const base of rolling) {
        if (base.period.days !== 365 || !Number.isFinite(base.capacityGb)) {
          continue;
        }
        for (const fill of rolling) {
          const steady = annualBaseSteady(base, fill, u, avg);
          const years = periodOf(steady.fillBuys, 120);
          if (years === null) continue;
          const sim = simulate(evenProfile(u, years * 365, avg), {
            scheduled: Array.from({ length: years }, (_, y) =>
              scheduledOf(base, y * 365, y * 365 + 365),
            ),
            fill,
          });
          const fills = Math.round(steady.fillBuys * years);
          expect(sim.fillBuys).toBe(fills);
          expect(sim.cost).toBe(years * base.price + fills * fill.price);
          expect(steady.cost * years).toBeCloseTo(sim.cost, 6);
          expect(steady.boughtGb * years).toBeCloseTo(sim.boughtGb, 6);
          expect(steady.wasteGb * years).toBeCloseTo(sim.wasteGb, 6);
          checked += 1;
        }
      }
      expect(checked).toBeGreaterThan(0);
    },
  );

  test("ちょうど 0.5 円になる年額を、誤差で切り捨てない", () => {
    // 3GB（30日間）990円を月6.3GBで使うと、年 25,294.5 円。以前は 25294.499999999996 で、円に丸めると1円少なかった。
    expect(repeatSteady(toppingOf("3g30"), dailyOf(6.3), 6.3).cost).toBe(
      25294.5,
    );
    // 1GB（180日間）1,260円を月0.35GBで使うと、年 5,365.5 円。
    expect(repeatSteady(toppingOf("1g180"), dailyOf(0.35), 0.35).cost).toBe(
      5365.5,
    );
  });
});
