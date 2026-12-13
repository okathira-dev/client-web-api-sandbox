import { contextOf } from "./__fixtures__/context";
import { createSteadyEvaluator } from "./strategies";
import {
  capacitySlackOf,
  headroomOf,
  longestDeliveryDaysOf,
} from "./tolerance";
import type { Topping } from "./types";
import { buildWinnerGrid } from "./winnerGrid";

const custom = (
  id: string,
  capacityGb: number,
  period: Topping["period"],
  price: number,
): Topping => ({ id, name: id, capacityGb, period, price, origin: "custom" });

describe("容量の余裕", () => {
  test("サブスクは開始日から1年の配信で最も長い期間で見る（29〜31日開始の初回は最大34日）", () => {
    expect(longestDeliveryDaysOf("2027-07-29")).toBe(34);
    expect(longestDeliveryDaysOf("2026-12-13")).toBe(31);
    // 31GB（毎月）を月30GBで使う。31日の月には収まるが、初回の34日間は足りず補充が起きる。
    const ctx = contextOf({
      horizonStart: "2027-07-29",
      extraToppings: [custom("m31", 31, { kind: "monthly" }, 1)],
    });
    const winner = createSteadyEvaluator(ctx)(30)[0];
    expect(winner?.groupKey).toBe("sub:m31");
    expect(winner?.fillUsed).toBe(true);
    const slack = winner && capacitySlackOf(winner, 30, ctx.horizonStart);
    expect(slack?.kind).toBe("monthly");
    if (slack?.kind === "monthly") {
      expect(slack.longestDays).toBe(34);
      expect(slack.slackGb).toBeCloseTo(-3, 9);
    }
  });

  test("毎月の使い放題は容量の上限がないものとして扱う", () => {
    const ctx = contextOf({
      extraToppings: [
        custom("mu", Number.POSITIVE_INFINITY, { kind: "monthly" }, 1),
      ],
    });
    const winner = createSteadyEvaluator(ctx)(30)[0];
    expect(winner?.groupKey).toBe("sub:mu");
    expect(winner && capacitySlackOf(winner, 30, ctx.horizonStart).kind).toBe(
      "unlimited",
    );
  });

  test("365日ものの繰り返しで容量を超える場合は、買い直しとして区別する", () => {
    const winner = createSteadyEvaluator(contextOf())(10)[0];
    expect(winner?.key).toBe("rep:120g365");
    const slack = winner && capacitySlackOf(winner, 10, "2026-12-01");
    expect(slack?.kind).toBe("annual");
    if (slack?.kind === "annual") {
      expect(slack.repeat).toBe(true);
      expect(slack.slackGb).toBeLessThan(0);
    }
  });
});

describe("追加購入の余裕", () => {
  test("補充が起きる買い方は、その単価で何回分かを数える", () => {
    const [winner, second] = createSteadyEvaluator(contextOf())(2.78);
    const headroom = winner && headroomOf(winner, second ?? null);
    expect(headroom).toEqual({
      kind: "count",
      diff:
        Math.round(second?.annualCost ?? 0) -
        Math.round(winner?.annualCost ?? 0),
      count: 1,
      unitPrice: 990,
    });
  });

  test.each([
    // [最適の年平均, 2番目の年平均, 期待する回数]
    [12000.4, 12990.4, 0], // 差990円＝1回分ちょうど。1回でも買えば同額で、回数の少ない2番目が上になる。
    [12000, 12991, 1],
    [12000.4, 12000.6, 0], // 円に丸めると差は1円。
    [12000, 12000, 0],
  ] as const)(
    "回数は円に丸めた差で数え、1回で差を使い切るなら0回（%s円 対 %s円）",
    (winnerCost, secondCost, count) => {
      const [base] = createSteadyEvaluator(contextOf())(2.78);
      if (!base) throw new Error("評価がない");
      const headroom = headroomOf(
        { ...base, annualCost: winnerCost, unitPrice: 990 },
        { ...base, annualCost: secondCost },
      );
      expect(headroom).toEqual({
        kind: "count",
        diff: Math.round(secondCost) - Math.round(winnerCost),
        count,
        unitPrice: 990,
      });
    },
  );

  test("補充が起きていない買い方は、単価を決めずに差額だけを示す", () => {
    // 以前は補充の同額タイブレークで選ばれた「1GB（7日間）」の390円を単価にしていた。
    const [winner, second] = createSteadyEvaluator(
      contextOf({ primeRequired: true }),
    )(2.78);
    expect(winner?.key).toBe("bundle:60g365p");
    const headroom = winner && headroomOf(winner, second ?? null);
    expect(headroom?.kind).toBe("amount");
  });
});

describe("計算量", () => {
  test("小容量・低価格の追加トッピングがあっても、最適の一覧はすぐ作れる", () => {
    // 以前は購入を1本ずつ記録していたため約7秒かかった組み合わせ。
    const ctx = contextOf({
      extraToppings: [
        custom("a", 0.1, { kind: "days", days: 365 }, 1),
        custom("m", 10, { kind: "monthly" }, 1),
      ],
    });
    const started = Date.now();
    const grid = buildWinnerGrid(createSteadyEvaluator(ctx));
    expect(Date.now() - started).toBeLessThan(3000);
    expect(grid.length).toBeGreaterThan(3000);
  });
});
