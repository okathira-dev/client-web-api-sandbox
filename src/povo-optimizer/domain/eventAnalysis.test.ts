/**
 * イベント込みの比較と突発専用プランの併用案。PR #683 のレビューで見つかった不具合の回帰テストを含む。
 */

import { CAPACITY_EPSILON_GB, EVENT_RANKING_LIMIT } from "../consts/model";
import { contextOf } from "./__fixtures__/context";
import { analyzeEvents, rowCost } from "./eventAnalysis";
import { buildEventDaily, type UsageEvent } from "./events";
import {
  evenProfile,
  profileOfDaily,
  type ScheduledPurchase,
  scheduledOf,
  simulate,
} from "./simulate";
import { type SpikeOption, spikeGroupsOf, spikeOptionsOf } from "./spikeCombo";
import {
  bestLiteralOfGroup,
  buildStrategyGroups,
  compareRankKeys,
  createSteadyEvaluator,
  evaluateLiteral,
  type LiteralEvaluation,
  literalOfEvaluation,
  type RankKey,
} from "./strategies";
import type { PlanContext, Topping } from "./types";

const yen = (n: number) => Math.round(n);

const custom = (
  id: string,
  capacityGb: number,
  period: Topping["period"],
  price: number,
): Topping => ({ id, name: id, capacityGb, period, price, origin: "custom" });

const days = (n: number) => ({ kind: "days", days: n }) as const;

const extra = (
  start: string,
  daysCount: number,
  totalGb: number,
  id = `e-${start}`,
): UsageEvent => ({
  id,
  label: id,
  start,
  days: daysCount,
  mode: "extra",
  totalGb,
});

const analyze = (
  avg: number,
  events: readonly UsageEvent[],
  ctx: PlanContext,
) =>
  analyzeEvents(avg, events, ctx, createSteadyEvaluator(ctx)(avg)[0] ?? null);

describe("通常時の最適", () => {
  test("補充が要らない最適は、イベント込みでは最安の補充を選ぶ（タイブレークの補充を固定しない）", () => {
    // プライム必要・月2.78GB・30日間で+30GB。以前は補充が「1GB（7日間）」に固定され、
    // 同じ買い方なのに「最適が変わる、差は360円」と出ていた。
    const ctx = contextOf({ primeRequired: true });
    const winner = createSteadyEvaluator(ctx)(2.78)[0];
    expect(winner?.key).toBe("bundle:60g365p");
    expect(winner?.fill).toBeNull();
    expect(winner?.unitPrice).toBeNull();
    const analysis = analyzeEvents(
      2.78,
      [extra("2026-12-01", 30, 30)],
      ctx,
      winner ?? null,
    );
    const topStrategy = analysis.rows.find((row) => row.kind === "strategy");
    expect(
      topStrategy?.kind === "strategy" ? topStrategy.evaluation.key : null,
    ).toBe("bundle:60g365p+3g30");
    expect(analysis.normalWinner?.key).toBe("bundle:60g365p+3g30");
    expect(yen(analysis.normalWinner?.annualCost ?? 0)).toBe(18680);
    expect(analysis.normalWinnerBaseline?.key).toBe("bundle:60g365p");
  });

  test("補充を使う最適は、イベント込みでも同じ補充のまま回す", () => {
    const ctx = contextOf();
    const winner = createSteadyEvaluator(ctx)(0.5)[0];
    expect(winner?.fill).not.toBeNull();
    const analysis = analyzeEvents(
      0.5,
      [extra("2026-12-01", 1, 1)],
      ctx,
      winner ?? null,
    );
    expect(analysis.normalWinner?.fill?.id).toBe(winner?.fill?.id);
  });
});

describe("「通常ペースなら」の比較値", () => {
  test("同じ買い方（同じ補充）をイベントなしで回した実額を出す", () => {
    // 以前は補充を選び直した価格（0.5GBサブスクの行で9,150円）を出していた。
    const ctx = contextOf();
    const analysis = analyze(0.5, [extra("2026-12-01", 1, 1)], ctx);
    const normal = evenProfile(analysis.built.normalDailyGb, 365);
    const strategies = analysis.rows.filter((row) => row.kind === "strategy");
    expect(strategies.length).toBeGreaterThan(0);
    for (const row of strategies) {
      const { evaluation } = row;
      if (!evaluation.fillUsed) continue;
      const expected =
        simulate(normal, evaluation.policy).cost + evaluation.primeCost;
      expect(row.normalCost).toBeCloseTo(expected, 6);
    }
  });

  test("年1回＋補充の行にも比較値を出す", () => {
    const ctx = contextOf();
    const analysis = analyze(4.6, [extra("2027-01-10", 3, 12)], ctx);
    const annual = analysis.rows.filter(
      (row) => row.kind === "strategy" && row.evaluation.kind === "annualBase",
    );
    expect(annual.length).toBeGreaterThan(0);
    for (const row of annual) {
      if (row.kind === "strategy") expect(row.normalCost).not.toBeNull();
    }
  });
});

describe("突発専用プランの併用案", () => {
  test("365日の実額で上位3件に入らない買い方を元にした併用案も見つける", () => {
    // 月5GB・初日に+50GB。以前は上位3件だけを元にしていたため18,760円の案を最安としていた。
    const analysis = analyze(5, [extra("2026-12-01", 1, 50)], contextOf());
    expect(analysis.best?.kind).toBe("combo");
    expect(
      yen(rowCost(analysis.best as NonNullable<typeof analysis.best>)),
    ).toBeLessThanOrEqual(18270);
  });

  test("2つの期間を一緒に逃がして初めて安くなる組み合わせを見つける", () => {
    // 2GB（365日・100円）と1日使い放題（30円）。初日と3日目に各+1GB。
    // 吸収200円、片方だけ逃がすと230円、両方なら160円。
    const ctx = contextOf({
      extraToppings: [
        custom("c2", 2, days(365), 100),
        custom("u1", Number.POSITIVE_INFINITY, days(1), 30),
      ],
    });
    const analysis = analyze(
      0.1,
      [extra("2026-12-01", 1, 1, "a"), extra("2026-12-03", 1, 1, "b")],
      ctx,
    );
    expect(analysis.best?.kind).toBe("combo");
    expect(yen(analysis.combo?.cost ?? 0)).toBe(160);
    expect(analysis.combo?.methods.map((m) => m.kind)).toEqual([
      "unlimited",
      "unlimited",
    ]);
    expect(analysis.comboSearchTruncated).toBe(false);
  });

  test("使い放題は、普段より多く使う日の一部だけに置く案も比べる", () => {
    // 月4GB・初日から2日間で+16GB。以前は2日とも使い放題（13,860円）を最安としていたが、
    // 1日目だけ使い放題にして2日目は60GBで賄う方が安い（13,200円＋330円）。
    const analysis = analyze(4, [extra("2026-12-01", 2, 16)], contextOf());
    expect(analysis.best?.kind).toBe("combo");
    expect(yen(analysis.combo?.cost ?? 0)).toBe(13530);
    const method = analysis.combo?.methods[0];
    expect(method?.kind).toBe("unlimited");
    if (method?.kind === "unlimited") {
      expect(method.count).toBe(1);
      expect(method.partial).toBe(true);
    }
  });

  test("既にある買い方と同じ中身になる案は、別の行として出さない", () => {
    for (const [avg, events, primeRequired] of [
      [2.78, [extra("2026-12-01", 30, 30)], true],
      [4, [extra("2026-12-01", 2, 16)], false],
      [0.5, [extra("2027-02-01", 1, 3)], false],
    ] as const) {
      const analysis = analyze(avg, events, contextOf({ primeRequired }));
      const combos = analysis.rows.filter((row) => row.kind === "combo");
      for (const row of combos) {
        if (row.kind !== "combo") continue;
        const duplicate = analysis.rows.some(
          (other) =>
            other.kind === "strategy" &&
            yen(other.evaluation.annualCost) === yen(row.combo.cost) &&
            other.evaluation.buysPerYear === row.combo.buys &&
            Math.abs(other.evaluation.boughtGbPerYear - row.combo.boughtGb) <
              1e-6,
        );
        expect(duplicate).toBe(false);
      }
    }
  });

  test("同額・同じ購入回数なら購入量が多い方を上位にする", () => {
    // B×2（1.4GB）と A＋1日2GB（3.3GB）はどちらも130円・2回。
    const ctx = contextOf({
      extraToppings: [
        custom("A", 1.3, days(365), 100),
        custom("B", 0.7, days(365), 65),
        custom("D", 2, days(1), 30),
      ],
    });
    const analysis = analyze(0.1, [extra("2026-12-01", 1, 0.15)], ctx);
    const [first, second] = analysis.rows;
    expect(first?.kind).toBe("combo");
    expect(second?.kind).toBe("strategy");
    if (first?.kind === "combo" && second?.kind === "strategy") {
      expect(yen(first.combo.cost)).toBe(yen(second.evaluation.annualCost));
      expect(first.combo.buys).toBe(second.evaluation.buysPerYear);
      expect(first.combo.boughtGb).toBeGreaterThan(
        second.evaluation.boughtGbPerYear,
      );
    }
  });

  test("前の期間に置いた使い放題の有効期間内の期間は、その旨を返す", () => {
    const ctx = contextOf({
      extraToppings: [custom("unl3", Number.POSITIVE_INFINITY, days(3), 400)],
    });
    const analysis = analyze(
      2.78,
      [extra("2026-12-01", 1, 30, "a"), extra("2026-12-03", 1, 30, "b")],
      ctx,
    );
    expect(analysis.combo?.methods.map((m) => m.kind)).toEqual([
      "unlimited",
      "covered",
    ]);
  });

  test.each([
    [6.4, false, ["2026-12-20", 2, 25], ["2027-08-11", 1, 40]],
    [2.78, true, ["2027-01-05", 3, 18], ["2027-01-12", 2, 9]],
    [12.5, false, ["2027-04-01", 7, 60], ["2027-10-30", 1, 5]],
  ] as const)(
    "分枝限定法の結果が総当たりと一致する（月平均%sGB・プライム=%s）",
    (avg, primeRequired, a, b) => {
      const ctx = contextOf({ primeRequired });
      const events = [
        extra(a[0], a[1], a[2], "a"),
        extra(b[0], b[1], b[2], "b"),
      ];
      const analysis = analyze(avg, events, ctx);
      expect(analysis.comboSearchTruncated).toBe(false);
      const expected = bruteForceCombo(avg, events, ctx);
      expect(analysis.combo ? yen(analysis.combo.cost) : null).toBe(
        expected ? yen(expected.cost) : null,
      );
    },
  );
});

describe("極端な入力", () => {
  test("1日に10万GBでも上限なしに数え、不足を無視しない", () => {
    const started = Date.now();
    const analysis = analyze(
      2.78,
      [extra("2026-12-01", 1, 100_000)],
      contextOf(),
    );
    expect(Date.now() - started).toBeLessThan(3000);
    // 3GB（30日間）のままなら33,334本以上買う（以前は1日1万本で打ち切り、約990万円と表示していた）。
    expect(analysis.normalWinner?.key).toBe("rep:3g30");
    expect(analysis.normalWinner?.sim.shortageGb).toBe(0);
    expect(analysis.normalWinner?.buysPerYear).toBeGreaterThanOrEqual(33_334);
    for (const row of analysis.rows) {
      if (row.kind === "strategy") {
        expect(row.evaluation.sim.shortageGb).toBe(0);
      }
    }
  });

  test("小容量の追加トッピングと大きなイベントでも、不足のある買い方は順位に載らない", () => {
    const ctx = contextOf({
      extraToppings: [custom("tiny", 0.1, days(365), 1)],
    });
    const analysis = analyze(0.1, [extra("2026-12-01", 1, 2000)], ctx);
    for (const row of analysis.rows) {
      if (row.kind === "strategy") {
        expect(row.evaluation.sim.shortageGb).toBe(0);
      }
    }
    // 初日だけ使い放題（330円）にし、残りを0.1GB（1円）で賄う。
    expect(analysis.best?.kind).toBe("combo");
    expect(yen(analysis.combo?.cost ?? 0)).toBe(343);
  });

  test("期間合計は上限に収め、数値でなければ0として扱う", () => {
    const built = buildEventDaily(
      1,
      [
        extra("2026-12-01", 1, 1e308, "a"),
        extra("2026-12-01", 1, 1e308, "b"),
        extra("2026-12-02", 1, Number.NaN, "c"),
      ],
      "2026-12-01",
    );
    expect(Number.isFinite(built.totalGb)).toBe(true);
    expect(built.daily[0]).toBeCloseTo(1 / 30 + 200_000, 6);
    expect(built.daily[1]).toBeCloseTo(1 / 30, 9);
  });
});

/** 併用案を、元の買い方 × 期間ごとの選び方の全組み合わせで調べる（テスト用の素朴な実装）。 */
const bruteForceCombo = (
  avg: number,
  events: readonly UsageEvent[],
  ctx: PlanContext,
): RankKey | null => {
  const built = buildEventDaily(avg, events, ctx.horizonStart);
  const profile = profileOfDaily(built.daily);
  const normal = evenProfile(built.normalDailyGb, built.daily.length);
  const groups = buildStrategyGroups(ctx);
  const ranked = evaluateLiteral(profile, ctx, groups);
  const bases = new Map<string, LiteralEvaluation>(
    ranked.map((e) => [e.key, e]),
  );
  const steady = createSteadyEvaluator(ctx)(avg)[0];
  const normalWinner = steady
    ? literalOfEvaluation(steady, profile, ctx, groups)
    : null;
  if (normalWinner) bases.set(normalWinner.key, normalWinner);
  const plainBest = evaluateLiteral(normal, ctx, groups)[0];
  const plainBestWithEvents = plainBest
    ? literalOfEvaluation(plainBest, profile, ctx, groups)
    : null;
  if (plainBestWithEvents) {
    bases.set(plainBestWithEvents.key, plainBestWithEvents);
  }
  for (const group of groups) {
    if (group.kind === "repeat") continue;
    const normalBest = bestLiteralOfGroup(group, normal, ctx);
    if (!normalBest?.fill) continue;
    const variant = literalOfEvaluation(normalBest, profile, ctx, groups);
    if (variant && !bases.has(variant.key)) bases.set(variant.key, variant);
  }
  const spikeGroups = spikeGroupsOf(built);
  const options = spikeOptionsOf(spikeGroups, ctx);
  /** 選び方の組み合わせで置くバケット。覆われた期間に買う組み合わせは null（調べない）。 */
  const injectionsOf = (
    choice: readonly number[],
  ): ScheduledPurchase[] | null => {
    let coveredUntil = Number.NEGATIVE_INFINITY;
    const injections: ScheduledPurchase[] = [];
    for (const [g, group] of spikeGroups.entries()) {
      // 前の期間の使い放題で覆われた期間には、別に買わない。
      const covered = group.excess.every(
        (value, i) =>
          value <= CAPACITY_EPSILON_GB || group.from + i < coveredUntil,
      );
      if (covered && choice[g] !== 0) return null;
      const option = options[g]?.[choice[g] as number] as SpikeOption;
      if (option.kind === "bucket") injections.push(...option.injections);
      if (option.kind !== "unlimited") continue;
      const validity = option.topping.period.days;
      for (const day of option.days) {
        if (day < coveredUntil) continue;
        injections.push(scheduledOf(option.topping, day, day + validity));
        coveredUntil = Math.max(coveredUntil, day + validity);
      }
    }
    return injections;
  };
  let best: RankKey | null = null;
  for (const base of bases.values()) {
    for (let c0 = 0; c0 < (options[0]?.length ?? 1); c0++) {
      for (let c1 = 0; c1 < (options[1]?.length ?? 1); c1++) {
        if (c0 === 0 && c1 === 0) continue;
        const injections = injectionsOf([c0, c1]);
        if (!injections) continue;
        const sim = simulate(profile, {
          scheduled: [...base.policy.scheduled, ...injections],
          fill: base.policy.fill,
        });
        const cost = sim.cost + base.primeCost;
        if (
          sim.shortageGb > CAPACITY_EPSILON_GB ||
          (base.policy.scheduled.length === 0 && sim.fillBuys === 0) ||
          Math.round(cost) >= Math.round(base.annualCost)
        ) {
          continue;
        }
        const key = {
          cost,
          buys: sim.buys,
          boughtGb: sim.boughtGb,
          order: base.order + 0.5,
        };
        if (!best || compareRankKeys(key, best) < 0) best = key;
      }
    }
  }
  // 順位表（上位 EVENT_RANKING_LIMIT 件）に入らない併用案と、既にある買い方と同じ中身の案は出さない。
  const shown = ranked.slice(0, EVENT_RANKING_LIMIT);
  const threshold = shown[shown.length - 1];
  if (
    best &&
    threshold &&
    Math.round(best.cost) > Math.round(threshold.annualCost)
  ) {
    return null;
  }
  const found = best;
  if (
    found &&
    shown.some(
      (e) =>
        Math.round(e.annualCost) === Math.round(found.cost) &&
        Math.abs(e.buysPerYear - found.buys) < 1e-6 &&
        Math.abs(e.boughtGbPerYear - found.boughtGb) < 1e-6,
    )
  ) {
    return null;
  }
  return best;
};
