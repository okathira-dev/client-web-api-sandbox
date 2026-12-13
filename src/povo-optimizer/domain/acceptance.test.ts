/**
 * プロトタイプの受け入れテスト（AT-1〜7）。
 * モデルを直した箇所は、期待値を新しいモデルの値にしてある（各テストのコメント参照）。
 */

import { PRIME_STANDALONE_ANNUAL_JPY } from "../consts/catalog";
import { contextOf } from "./__fixtures__/context";
import { annualOf } from "./conversions";
import { analyzeEvents, rowCost } from "./eventAnalysis";
import type { UsageEvent } from "./events";
import { createSteadyEvaluator } from "./strategies";

const yen = (n: number) => Math.round(n);

const eventOf = (days: number, totalGb: number): UsageEvent => ({
  id: "e1",
  label: "突発利用",
  start: "2026-12-01",
  days,
  mode: "extra",
  totalGb,
});

describe("受け入れテスト", () => {
  test("AT-1：月平均2.78GBでは3GB（30日間）の繰り返しが最適", () => {
    const evaluate = createSteadyEvaluator(contextOf());
    const [winner, second] = evaluate(2.78);
    expect(annualOf(2.78)).toBeCloseTo(33.82, 2);
    expect(winner?.key).toBe("rep:3g30");
    expect(yen(winner?.annualCost ?? 0)).toBe(12045);
    expect(winner?.buysPerYear).toBeCloseTo(12.17, 2);
    expect(second?.key).toBe("rep:60g365");
    expect(yen(second?.annualCost ?? 0)).toBe(13200);
    expect(yen((second?.annualCost ?? 0) - (winner?.annualCost ?? 0))).toBe(
      1155,
    );
  });

  test("AT-2：プライムが必要なら60GB＋プライムを年1回（16,700円）", () => {
    const evaluate = createSteadyEvaluator(contextOf({ primeRequired: true }));
    const [winner] = evaluate(2.78);
    expect(winner?.key).toBe("bundle:60g365p");
    expect(winner?.fillUsed).toBe(false);
    expect(yen(winner?.annualCost ?? 0)).toBe(16700);
    const dataOnly = createSteadyEvaluator(contextOf())(2.78)[0];
    expect(yen((dataOnly?.annualCost ?? 0) + PRIME_STANDALONE_ANNUAL_JPY)).toBe(
      17945,
    );
  });

  test("AT-3：月平均10GBは120GB（365日間）の繰り返しで年21,900円", () => {
    // プロトタイプの期待値21,600円は年12か月換算の値。年121.67GBは120GBを超えるため、
    // 365日あたりの長期平均は 121.67 ÷ 120 × 21,600 = 21,900円になる。
    const [winner] = createSteadyEvaluator(contextOf())(10);
    expect(winner?.key).toBe("rep:120g365");
    expect(yen(winner?.annualCost ?? 0)).toBe(21900);
  });

  test("AT-4：使い放題だけを毎日買うと年365回・120,450円・失効0", () => {
    const unlimited = createSteadyEvaluator(contextOf())(2.78).find(
      (e) => e.key === "rep:unl24",
    );
    expect(unlimited?.buysPerYear).toBe(365);
    expect(yen(unlimited?.annualCost ?? 0)).toBe(120450);
    expect(unlimited?.wasteGbPerYear).toBe(0);
  });

  describe("イベント（集計期間365日の実額）", () => {
    const ctx = contextOf();
    const steadyWinner = createSteadyEvaluator(ctx)(2.78)[0] ?? null;

    test("AT-5：1日に30GBなら、その日だけ使い放題を置く併用案が最安", () => {
      const analysis = analyzeEvents(2.78, [eventOf(1, 30)], ctx, steadyWinner);
      expect(analysis.best?.kind).toBe("combo");
      expect(
        yen(rowCost(analysis.best as NonNullable<typeof analysis.best>)),
      ).toBe(13200);
      expect(analysis.combo?.methods[0]?.kind).toBe("unlimited");
      expect(yen(analysis.normalWinner?.annualCost ?? 0)).toBe(22770);
    });

    test("AT-6：1日に1GBなら通常の買い方で吸収でき、併用案は勝たない", () => {
      // 併用案はすべての買い方を元に探すので、高い買い方を元にした併用案は見つかることがある。
      // 最安は通常時の最適のまま。
      const analysis = analyzeEvents(2.78, [eventOf(1, 1)], ctx, steadyWinner);
      const best = analysis.best;
      expect(best?.kind).toBe("strategy");
      if (best?.kind === "strategy") {
        expect(best.evaluation.key).toBe(analysis.normalWinner?.key);
      }
      if (analysis.combo && best) {
        expect(yen(analysis.combo.cost)).toBeGreaterThan(yen(rowCost(best)));
      }
    });

    test("AT-7：30日で20GBなら60GB（365日間）が最安で、併用案は勝たない", () => {
      const analysis = analyzeEvents(
        2.78,
        [eventOf(30, 20)],
        ctx,
        steadyWinner,
      );
      expect(analysis.best?.kind).toBe("strategy");
      expect(
        yen(rowCost(analysis.best as NonNullable<typeof analysis.best>)),
      ).toBe(13200);
      if (analysis.combo) {
        expect(yen(analysis.combo.cost)).toBeGreaterThanOrEqual(13200);
      }
    });
  });
});
