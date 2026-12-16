import { WINNER_TABLE } from "../consts/winnerTable";
import { contextOf } from "./__fixtures__/context";
import { evenProfile, simulate } from "./simulate";
import { createSteadyEvaluator } from "./strategies";
import {
  capacitySlackOf,
  findSwitchPoints,
  headroomOf,
  longestDeliveryDaysOf,
} from "./tolerance";
import type { RollingTopping, Topping } from "./types";
import { winnerTableFor } from "./winnerTable";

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

describe("容量をちょうど使い切る場合", () => {
  test("365日ものをちょうど1年で使い切るなら、余裕は 0（容量を超える扱いにしない）", () => {
    // 6.57GB（365日間）を月0.54GBで使うと、年 6.57GB でちょうど使い切る。
    // 以前は 0.54 ÷ 30 × 365 の誤差で余裕が負になり、「容量を超えるため買い直す」と説明していた。
    const ctx = contextOf({
      extraToppings: [custom("y657", 6.57, { kind: "days", days: 365 }, 100)],
    });
    const winner = createSteadyEvaluator(ctx)(0.54)[0];
    expect(winner?.key).toBe("rep:y657");
    expect(winner?.buysPerYear).toBe(1);
    const slack = winner && capacitySlackOf(winner, 0.54, ctx.horizonStart);
    expect(slack).toMatchObject({ kind: "annual", repeat: true, slackGb: 0 });
  });

  test("毎月のものをいちばん長い月でちょうど使い切るなら、余裕は 0", () => {
    // 2.17GB（毎月）を月2.1GBで使うと、31日の月は 2.17GB でちょうど使い切る。
    const ctx = contextOf({
      extraToppings: [custom("m217", 2.17, { kind: "monthly" }, 1)],
    });
    const winner = createSteadyEvaluator(ctx)(2.1)[0];
    expect(winner?.key).toBe("sub:m217");
    expect(winner?.fillUsed).toBe(false);
    const slack = winner && capacitySlackOf(winner, 2.1, ctx.horizonStart);
    expect(slack).toMatchObject({
      kind: "monthly",
      longestDays: 31,
      slackGb: 0,
    });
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
  // 以前は購入を1本ずつ記録していたため、最適の一覧に約7秒かかった組み合わせ。
  // かかる時間は実行環境で大きく変わるので、まとめて数えていることを記録の件数で確かめる。
  test("小容量・低価格の追加トッピングでも、補充は1本ずつ記録せずにまとめて数える", () => {
    const tiny: RollingTopping = {
      ...custom("a", 0.1, { kind: "days", days: 365 }, 1),
      period: { kind: "days", days: 365 },
    };
    const sim = simulate(
      evenProfile(200 / 30, 365),
      { scheduled: [], fill: tiny },
      { record: true },
    );
    expect(sim.buys).toBeGreaterThan(24_000);
    expect(sim.purchases.length).toBeLessThanOrEqual(3);
  });
});

const tableOf = (horizonStart: string) => {
  const table = winnerTableFor(WINNER_TABLE, horizonStart);
  if (!table) throw new Error(`${horizonStart} の一覧がない`);
  return table;
};

describe("最適が切り替わる月平均", () => {
  test.each([
    // [開始日, 月平均, 下の端, 上の端（null は入力の上限まで変わらない）]
    ["2026-12-01", 2.78, 0.81, 3.28],
    ["2026-12-01", 5, 3.29, 8.06],
    ["2026-12-01", 20, 12.06, 43.97],
    ["2026-12-01", 0.47, 0.47, 0.48],
    ["2026-12-01", 120, 43.98, null],
    // 4月30日に始めると、0.47GB では 1GB（180日間）が安く、0.5GB（毎月）＋買い足しは 0.48GB だけ最安になる。
    ["2026-04-30", 0.48, 0.48, 0.48],
  ] as const)(
    "0.01GB 刻みで、今の買い方のままでいる端の値を返す（%s開始、月平均%sGB）",
    (horizonStart, avg, lowerGb, upperGb) => {
      const evaluate = createSteadyEvaluator(contextOf({ horizonStart }));
      const winner = evaluate(avg)[0];
      if (!winner) throw new Error("評価がない");
      const { upper, lower } = findSwitchPoints(
        evaluate,
        tableOf(horizonStart),
        avg,
        winner,
      );
      // 以前は境目の近似値を返し、四捨五入した表示（例：3.29）を入力すると別の買い方が最適になっていた。
      expect(upper?.limitGb ?? null).toBe(upperGb);
      expect(lower?.limitGb).toBe(lowerGb);
      const familyAt = (hundredths: number) =>
        evaluate(hundredths / 100)[0]?.familyKey;
      const low = Math.round(lowerGb * 100);
      expect(familyAt(low)).toBe(winner.familyKey);
      expect(familyAt(low - 1)).toBe(lower?.next.familyKey);
      expect(familyAt(low - 1)).not.toBe(winner.familyKey);
      if (upperGb !== null) {
        const up = Math.round(upperGb * 100);
        expect(familyAt(up)).toBe(winner.familyKey);
        expect(familyAt(up + 1)).toBe(upper?.next.familyKey);
        expect(familyAt(up + 1)).not.toBe(winner.familyKey);
      }
    },
  );

  test("0.01GB 刻みに乗らない月平均でも、刻みの点だけを端にする", () => {
    const evaluate = createSteadyEvaluator(contextOf());
    const winner = evaluate(3.283)[0];
    if (!winner) throw new Error("評価がない");
    const { upper, lower } = findSwitchPoints(
      evaluate,
      tableOf(contextOf().horizonStart),
      3.283,
      winner,
    );
    // 3.29 は別の買い方なので、今の値が端になる。
    expect(upper?.limitGb).toBe(3.283);
    expect(lower?.limitGb).toBe(0.81);
  });
});
