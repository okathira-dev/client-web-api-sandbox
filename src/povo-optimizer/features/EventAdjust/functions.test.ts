import { contextOf } from "../../domain/__fixtures__/context";
import { analyzeEvents } from "../../domain/eventAnalysis";
import type { UsageEvent } from "../../domain/events";
import { createSteadyEvaluator } from "../../domain/strategies";
import { describeMethod, verdictOf } from "./functions";

const trip: UsageEvent = {
  id: "trip",
  label: "旅行",
  start: "2026-12-01",
  days: 30,
  mode: "extra",
  totalGb: 30,
};

describe("突発利用の判定文", () => {
  test("通常時の最適と同じ買い方なら「通常時と同じ」と言い、イベントで初めて要る補充を添える", () => {
    const ctx = contextOf({ primeRequired: true });
    const winner = createSteadyEvaluator(ctx)(2.78)[0] ?? null;
    const analysis = analyzeEvents(2.78, [trip], ctx, winner);
    const text = verdictOf(analysis, "旅行", ctx.horizonStart);
    expect(text).toContain(
      "最適は通常時と同じ「60GB（365日間）＋プライム を年1回」です（容量が足りなくなる分は 3GB（30日間） で補充）",
    );
    expect(text).toContain(
      "通常ペースで 16,700円 → イベント込みで 18,680円（+1,980円）",
    );
    expect(text).not.toContain("最適が変わります");
  });

  test("前の期間の使い放題で覆われた期間は、吸収ではなくその旨を書く", () => {
    expect(
      describeMethod(
        { kind: "covered", from: 2, to: 2, excessGb: 30 },
        "2026-12-01",
      ),
    ).toContain("前の期間に置いた使い放題の有効期間内");
  });
});
