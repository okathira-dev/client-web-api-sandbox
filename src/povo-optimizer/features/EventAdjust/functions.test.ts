import { contextOf } from "../../domain/__fixtures__/context";
import {
  analyzeEvents,
  finishEventAnalysis,
  prepareEventAnalysis,
} from "../../domain/eventAnalysis";
import type { UsageEvent } from "../../domain/events";
import { createSteadyEvaluator } from "../../domain/strategies";
import { describeMethod, verdictOf } from "./functions";

const event = (
  start: string,
  days: number,
  totalGb: number,
  mode: UsageEvent["mode"] = "extra",
): UsageEvent => ({
  id: `e-${start}`,
  label: "旅行",
  start,
  days,
  mode,
  totalGb,
});

const verdictFor = (
  avg: number,
  events: readonly UsageEvent[],
  primeRequired = false,
) => {
  const ctx = contextOf({ primeRequired });
  const winner = createSteadyEvaluator(ctx)(avg)[0] ?? null;
  const analysis = analyzeEvents(avg, events, ctx, winner);
  const verdict = verdictOf(analysis, "旅行", ctx.horizonStart);
  if (!verdict) throw new Error("判定文がない");
  return { verdict, text: [verdict.headline, ...verdict.points].join("\n") };
};

describe("イベントを入れた1年の判定文", () => {
  test("イベントがないときの最安と同じ買い方なら「のまま」と言い、支払額の変化を示す", () => {
    const { verdict } = verdictFor(2.78, [event("2026-12-05", 1, 1)]);
    expect(verdict.headline).toBe(
      "イベント（旅行）があっても、この1年の最安は「3GB（30日間） を繰り返し買う」のままです。",
    );
    expect(verdict.points[0]).toBe(
      "イベントがあっても、この1年の支払額は変わりません（12,870円）。",
    );
  });

  test("+0GBのイベントでは「変わる」と言わない（長く続けたときの最安と1年の最安の違いは別に説明する）", () => {
    // 月3.27GBでは、長く続けたときの最安（3GBを繰り返し）と、この1年の最安（60GBを1回）が違う。
    const { verdict, text } = verdictFor(3.27, [event("2026-12-01", 1, 0)]);
    expect(verdict.headline).toContain("のままです");
    expect(text).not.toContain("変わります");
    expect(text).toContain("結論の買い方は約 731円分を翌年に持ち越す");
  });

  test("買い足しが起きず中身が同じなら、買い足し用のトッピングが違っても「のまま」と言う", () => {
    // 月10GB・30日間の合計を1GBにすると使う量が減り、「120GBを年1回＋買い足し」は買い足さない。
    const { verdict, text } = verdictFor(10, [
      { ...event("2026-12-01", 30, 1), mode: "total" },
    ]);
    expect(verdict.headline).toContain("のままです");
    expect(text).toContain("780円減ります");
    expect(text).not.toContain("0円高く");
  });

  test("イベント分を別に買う案が最安なら、内訳とイベントがないときの最安との差を示す", () => {
    const { verdict } = verdictFor(2.78, [event("2026-12-01", 30, 30)], true);
    expect(verdict.headline).toContain(
      "イベント（旅行）の日だけ別にトッピングを買い",
    );
    expect(verdict.headline).toContain("支払額は 18,020円");
    expect(verdict.points).toContain(
      "12/1〜12/30（普段より 30 GB 多い）：データ使い放題（24時間） を 1回（12/1）、330円 × 1 = 330円。残りはこの買い方のまま使う",
    );
    expect(verdict.points).toContain(
      "イベントがないときの最安「60GB（365日間）＋プライム を年1回」のまま使うと 18,680円で、660円高くなります。",
    );
  });

  test("イベントがないときの最安が翌年に持ち越す分で差が埋まるなら、乗り換えなくてよいと添える", () => {
    // 月1GB・+5GB。60GBを1回（13,200円）が最安だが、3GBの繰り返し（13,860円）は約825円分を持ち越す。
    const { verdict } = verdictFor(1, [event("2026-12-01", 1, 5)]);
    expect(verdict.headline).toContain("に変わります");
    expect(verdict.points.some((p) => p.startsWith("ただし"))).toBe(true);
    expect(verdict.points.join("")).toContain("約 825円分");
  });

  test("前の期間の使い放題で覆われた期間は、別に買わずその旨を書く", () => {
    expect(
      describeMethod(
        { kind: "covered", from: 2, to: 2, excessGb: 30 },
        "2026-12-01",
      ),
    ).toBe(
      "12/3（普段より 30 GB 多い）：前のイベントで買った使い放題の有効期間内",
    );
  });

  test("併用案の探索に失敗したら、併用案を除いた順位であることを示す", () => {
    // 月5GB・初日に+50GB。併用案（13,920円）を除くと、最安は21,600円の買い方になる。
    const ctx = contextOf();
    const avg = 5;
    const events = [event("2026-12-01", 1, 50)];
    const winner = createSteadyEvaluator(ctx)(avg)[0] ?? null;
    const full = analyzeEvents(avg, events, ctx, winner);
    expect(full.comboStatus).toBe("done");
    expect(full.best?.kind === "combo" && full.best.combo.cost).toBe(13920);

    const failed = finishEventAnalysis(
      prepareEventAnalysis(avg, events, ctx, winner),
      "failed",
      ctx,
    );
    expect(failed.comboStatus).toBe("failed");
    expect(failed.combo).toBeNull();
    expect(
      failed.best?.kind === "strategy" && failed.best.evaluation.annualCost,
    ).toBe(21600);
    const verdict = verdictOf(failed, "旅行", ctx.horizonStart);
    expect(verdict?.headline.startsWith("（別に買う案を除く）")).toBe(true);
    expect(verdict?.points.at(-1)).toBe(
      "イベント分を別に買う組み合わせを計算できませんでした。その案を含めると、もっと安くなることがあります。",
    );
  });
});
