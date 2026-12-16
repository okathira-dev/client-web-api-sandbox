import {
  AVG_MONTHLY_MAX_GB,
  AVG_MONTHLY_MIN_GB,
  CHART_MAX_AVG_GB,
} from "../consts/model";
import { WINNER_TABLE } from "../consts/winnerTable";
import { contextOf } from "./__fixtures__/context";
import { analyzeEvents } from "./eventAnalysis";
import { buildEventDaily, type UsageEvent } from "./events";
import {
  buildRangeTable,
  chartHundredths,
  envelopeSeries,
  switchMarkersOf,
} from "./rangeTable";
import { evenProfile, simulate } from "./simulate";
import { spikeGroupsOf, spikeOptionsOf } from "./spikeCombo";
import {
  compareEvaluations,
  createSteadyEvaluator,
  evaluateLiteral,
  familyKeyOfKey,
} from "./strategies";
import { findSwitchPoints } from "./tolerance";
import type { Topping } from "./types";
import { winnerTableFor } from "./winnerTable";

const custom = (
  id: string,
  capacityGb: number,
  period: Topping["period"],
  price: number,
): Topping => ({
  id,
  name: id,
  capacityGb,
  period,
  price,
  origin: "custom",
});

describe("プライム", () => {
  test("プライム付きトッピングは集計期間に1回だけ買い、補充に使わない", () => {
    const ctx = contextOf({ primeRequired: true });
    const profile = evenProfile(15 / 30, 365);
    for (const evaluation of evaluateLiteral(profile, ctx)) {
      const { purchases } = simulate(profile, evaluation.policy, {
        record: true,
      });
      const bundleBuys = purchases.filter((p) => p.toppingId.endsWith("p"));
      if (evaluation.kind === "primeBundle") {
        expect(bundleBuys).toHaveLength(1);
        expect(bundleBuys[0]?.role).toBe("scheduled");
      } else {
        expect(bundleBuys).toHaveLength(0);
        expect(evaluation.primeCost).toBe(5900);
      }
    }
  });

  test("プライム不要なら同梱トッピングは候補に入らない", () => {
    const results = createSteadyEvaluator(contextOf())(2.78);
    expect(results.some((e) => e.kind === "primeBundle")).toBe(false);
  });
});

describe("順位の一意性とセクション間の一致", () => {
  test.each([false, true])(
    "どの2件も同順にならない（プライム=%s）",
    (primeRequired) => {
      const evaluate = createSteadyEvaluator(contextOf({ primeRequired }));
      for (const avg of [0.47, 2.78, 4.93, 10, 30]) {
        const results = evaluate(avg);
        for (let i = 1; i < results.length; i++) {
          expect(
            compareEvaluations(
              results[i - 1] as (typeof results)[number],
              results[i] as (typeof results)[number],
            ),
          ).toBeLessThan(0);
        }
      }
    },
  );

  test("結論・一覧・レンジ表・グラフ・切り替わりの目安が同じ評価を使う", () => {
    const evaluate = createSteadyEvaluator(contextOf());
    const table = winnerTableFor(WINNER_TABLE, contextOf().horizonStart);
    if (!table) throw new Error("一覧がない");
    const rows = buildRangeTable(table, evaluate);
    // レンジ表の行は一覧の区間を系統ごとにまとめたもので、隙間なく入力の範囲を覆う。
    expect(rows[0]?.fromGb).toBe(AVG_MONTHLY_MIN_GB);
    expect(rows[rows.length - 1]?.toGb).toBe(AVG_MONTHLY_MAX_GB);
    rows.forEach((row, i) => {
      if (i > 0)
        expect(row.fromGb).toBeCloseTo((rows[i - 1]?.toGb ?? 0) + 0.01);
      const from = evaluate(row.fromGb, { winnerOnly: true })[0];
      const to = evaluate(row.toGb, { winnerOnly: true })[0];
      expect([row.fromGb, from?.familyKey, from?.annualCost]).toEqual([
        row.fromGb,
        row.familyKey,
        row.costFrom,
      ]);
      expect([row.toGb, to?.familyKey, to?.annualCost]).toEqual([
        row.toGb,
        row.familyKey,
        row.costTo,
      ]);
    });
    // グラフの最安の線は、各点で結論と同じ最安の金額を通る。
    const envelope = envelopeSeries(
      table,
      evaluate,
      chartHundredths(CHART_MAX_AVG_GB),
    );
    for (const point of envelope.points) {
      expect([point.avg, point.cost]).toEqual([
        point.avg,
        evaluate(point.avg, { winnerOnly: true })[0]?.annualCost,
      ]);
    }
    // 最安が変わる点は、レンジ表の行の始まり（グラフの範囲内）。
    expect(
      switchMarkersOf(table, evaluate, CHART_MAX_AVG_GB).map((m) => m.avg),
    ).toEqual(
      rows
        .slice(1)
        .map((row) => row.fromGb)
        .filter((gb) => gb <= CHART_MAX_AVG_GB),
    );
    const winner = evaluate(2.78)[0];
    if (!winner) throw new Error("no winner");
    const { upper } = findSwitchPoints(evaluate, table, 2.78, winner);
    expect(upper).not.toBeNull();
    if (upper) {
      expect(evaluate(upper.limitGb)[0]?.familyKey).toBe(winner.familyKey);
      expect(evaluate(upper.limitGb + 0.01)[0]?.familyKey).not.toBe(
        winner.familyKey,
      );
    }
  });

  test.each([false, true])(
    "買い方を1つだけ評価しても、全体を評価したときと同じ結果になる（プライム=%s）",
    (primeRequired) => {
      const ctx = contextOf({
        primeRequired,
        extraToppings: [custom("m", 2, { kind: "monthly" }, 700)],
      });
      const evaluate = createSteadyEvaluator(ctx);
      for (const avg of [0.3, 0.62, 2.78, 9.5, 35, 120]) {
        for (const evaluation of evaluate(avg)) {
          expect(familyKeyOfKey(evaluation.key)).toBe(evaluation.familyKey);
          expect(evaluate(avg, { key: evaluation.key })).toEqual([evaluation]);
        }
      }
    },
  );
});

describe("追加トッピング", () => {
  test("期間を日数で数えるトッピングは繰り返し・年間ベース・補充の候補になる", () => {
    const limited = custom("lim12", 12, { kind: "days", days: 365 }, 6240);
    const evaluate = createSteadyEvaluator(
      contextOf({ extraToppings: [limited] }),
    );
    expect(evaluate(0.8)[0]?.key).toBe("rep:lim12");
    const keys = evaluate(2.78).map((e) => e.groupKey);
    expect(keys).toContain("base:lim12");
  });

  test("暦月で数えるトッピングはサブスクとして扱い、365日あたりに直す", () => {
    const monthly = custom("m3", 3, { kind: "monthly" }, 800);
    const [winner] = createSteadyEvaluator(
      contextOf({ extraToppings: [monthly] }),
    )(2);
    expect(winner?.key).toBe("sub:m3");
    // 2026-12-01 から48回の配信は1,461日。365日あたり 48 × 800 ÷ (1461 ÷ 365) 円。
    expect(winner?.annualCost).toBeCloseTo((48 * 800 * 365) / 1461, 6);
    expect(winner?.buysPerYear).toBeCloseTo((48 * 365) / 1461, 9);
  });

  test("日数指定の使い放題は突発日の候補になり、有効期間内は1本でまかなう", () => {
    const week = custom(
      "unl7",
      Number.POSITIVE_INFINITY,
      { kind: "days", days: 7 },
      2000,
    );
    const ctx = contextOf({ extraToppings: [week] });
    const winner = createSteadyEvaluator(ctx)(2.78)[0] ?? null;
    const analysis = analyzeEvents(
      2.78,
      [
        {
          id: "trip",
          label: "旅行",
          start: "2027-03-01",
          days: 7,
          mode: "extra",
          totalGb: 70,
        },
      ],
      ctx,
      winner,
    );
    const method = analysis.combo?.methods[0];
    expect(method?.kind).toBe("unlimited");
    if (method?.kind === "unlimited") {
      expect(method.topping.id).toBe("unl7");
      expect(method.count).toBe(1);
    }
  });
});

describe("突発専用プラン", () => {
  test("専用トッピングは跳ね分を賄う日に分けて置く", () => {
    const ctx = contextOf();
    const events: UsageEvent[] = [
      {
        id: "long",
        label: "長期",
        start: "2026-12-01",
        days: 60,
        mode: "extra",
        totalGb: 50,
      },
    ];
    // 3GB（30日間）で跳ね分（60日で50GB）をすべて賄う選び方は、尽きる日ごとに1回ずつ置く。
    const [group] = spikeGroupsOf(
      buildEventDaily(2.78, events, ctx.horizonStart),
    );
    const full = spikeOptionsOf(group ? [group] : [], ctx)[0]?.find(
      (option) =>
        option.kind === "bucket" && option.full && option.topping.id === "3g30",
    );
    expect(full?.kind).toBe("bucket");
    if (full?.kind === "bucket") {
      const days = full.injections.map((p) => p.day);
      expect(new Set(days).size).toBe(days.length);
      expect(days.length).toBeGreaterThan(1);
    }
    // 全部を初日に置くプロトタイプ（18,760円）より安い。60GBに30GBを1回足す案（15,980円）になる。
    const winner = createSteadyEvaluator(ctx)(2.78)[0] ?? null;
    const analysis = analyzeEvents(2.78, events, ctx, winner);
    expect(Math.round(analysis.combo?.cost ?? Number.POSITIVE_INFINITY)).toBe(
      15980,
    );
  });

  test("通常ペースの集計期間では、年間ベースは1回だけ買う", () => {
    const ctx = contextOf();
    const profile = evenProfile(10 / 30, 365);
    for (const evaluation of evaluateLiteral(profile, ctx)) {
      if (evaluation.kind !== "annualBase") continue;
      const { purchases } = simulate(profile, evaluation.policy, {
        record: true,
      });
      expect(purchases.filter((p) => p.role === "scheduled")).toHaveLength(1);
    }
  });
});

describe("定常値の順位は厳密な値で決める", () => {
  test("ちょうど 0.5 円の年額どうしは同額として、買う回数の少ない方を上にする", () => {
    // 月5.5GB：3GB（30日間）990円も、1GB（365日間）330円の繰り返しも、年 22,082.5 円。
    // 以前は後者だけ 22082.499999999996 になり、1円安いものとして上に来ていた。
    const evaluate = createSteadyEvaluator(
      contextOf({
        extraToppings: [custom("g1", 1, { kind: "days", days: 365 }, 330)],
      }),
    );
    const results = evaluate(5.5);
    const three = results.find((r) => r.key === "rep:3g30");
    const one = results.find((r) => r.key === "rep:g1");
    expect(three?.annualCost).toBe(22082.5);
    expect(one?.annualCost).toBe(22082.5);
    expect(results.findIndex((r) => r.key === "rep:3g30")).toBeLessThan(
      results.findIndex((r) => r.key === "rep:g1"),
    );
  });

  test("買う回数の差が100万分の1回より小さくても、少ない方を上にする", () => {
    // 12GB（365日間）を月1.97GBで使う。繰り返しは年 1.99736111… 回、
    // 「年1回＋同じものを買い足し」は年 1.99736148… 回で、円に丸めた金額は同じ。
    // 以前は回数を同じとみなし、買う量の多い「年1回＋買い足し」を最適にしていた。
    const evaluate = createSteadyEvaluator(
      contextOf({
        extraToppings: [custom("y12", 12, { kind: "days", days: 365 }, 1260)],
      }),
    );
    const results = evaluate(1.97);
    expect(results[0]?.key).toBe("rep:y12");
    expect(results[1]?.key).toBe("base:y12+y12");
    expect(Math.round(results[0]?.annualCost ?? 0)).toBe(
      Math.round(results[1]?.annualCost ?? 0),
    );
    expect(evaluate(1.97, { winnerOnly: true })[0]?.key).toBe("rep:y12");
  });
});
