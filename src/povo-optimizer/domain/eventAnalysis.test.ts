/**
 * イベント込みの比較と突発専用プランの併用案。PR #683 のレビューで見つかった不具合の回帰テストを含む。
 */

import { CAPACITY_EPSILON_GB, EVENT_RANKING_LIMIT } from "../consts/model";
import { contextOf } from "./__fixtures__/context";
import {
  analyzeEvents,
  prepareEventAnalysis,
  rowCost,
  searchEventCombo,
} from "./eventAnalysis";
import { buildEventDaily, type UsageEvent } from "./events";
import {
  evenProfile,
  profileOfDaily,
  type ScheduledPurchase,
  scheduledOf,
  simulate,
} from "./simulate";
import { samePurchasesAs, spikeGroupsOf, spikeOptionsOf } from "./spikeCombo";
import {
  bestLiteralOfGroup,
  buildStrategyGroups,
  compareRankKeys,
  createSteadyEvaluator,
  evaluateLiteral,
  isRolling,
  type LiteralEvaluation,
  literalOfEvaluation,
  type RankKey,
  rankKeyOf,
} from "./strategies";
import type { PlanContext, RollingTopping, Topping } from "./types";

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

  test("前の期間の使い放題が一部の日だけを覆うとき、残りの日に置く使い放題も比べる", () => {
    // 3日間の使い放題（300円）を12/2に置くと12/4まで覆い、次の期間（12/4〜12/5）は12/5だけが残る。
    // 以前は「12/4に1本」と「12/4・12/5に置く」を同じ候補として除き、12/5に3日間を置く案（300円）を
    // 調べず、1日使い放題（330円）を置いていた。
    const ctx = contextOf({
      extraToppings: [custom("unl3", Number.POSITIVE_INFINITY, days(3), 300)],
    });
    const analysis = analyze(
      2.78,
      [extra("2026-12-02", 1, 40, "a"), extra("2026-12-04", 2, 60, "b")],
      ctx,
    );
    expect(yen(analysis.combo?.cost ?? 0)).toBe(13470);
    const methods = analysis.combo?.methods ?? [];
    expect(methods.map((m) => m.kind)).toEqual(["unlimited", "unlimited"]);
    const second = methods[1];
    if (second?.kind === "unlimited") {
      expect(second.topping.id).toBe("unl3");
      expect(second.purchases).toEqual([{ day: 4, count: 1 }]);
      // 12/4は前の使い放題、12/5はこの使い放題で賄うので、一部ではない。
      expect(second.partial).toBe(false);
    }
  });

  test("最安の併用案が既にある買い方と同じ中身なら、その次に安い併用案を出す", () => {
    // 月12.5GB・1/18に+1GB、1/24から3日間で+1GB。最安の併用案は順位表の買い方と同じ中身になる。
    // 以前はそれを除いた結果、併用案の行がなくなっていた。
    const analysis = analyze(
      12.5,
      [extra("2027-01-18", 1, 1, "a"), extra("2027-01-24", 3, 1, "b")],
      contextOf(),
    );
    expect(yen(analysis.combo?.cost ?? 0)).toBe(29900);
    const combo = analysis.combo;
    expect(
      combo &&
        analysis.rows.some(
          (row) =>
            row.kind === "strategy" &&
            samePurchasesAs(rankKeyOf(row.evaluation), {
              cost: combo.cost,
              buys: combo.buys,
              boughtGb: combo.boughtGb,
              order: 0,
            }),
        ),
    ).toBe(false);
  });

  test("12件のイベントで全期間の組み合わせの最安を求める", () => {
    // 29日おきに1〜3日・各+20GB。以前は探索を途中で終え、20,130円を出していた（最安は19,800円）。
    const events = Array.from({ length: 12 }, (_, i) =>
      extra(isoDay(i * 29), [1, 3, 2][i % 3] as number, 20, `e${i}`),
    );
    const analysis = analyze(2.78, events, contextOf());
    expect(
      yen(rowCost(analysis.best as NonNullable<typeof analysis.best>)),
    ).toBe(19800);
  }, 60_000);

  test("進み具合は減らずに 1 で終わり、報告を受けても結果は変わらない", () => {
    const events = Array.from({ length: 12 }, (_, i) =>
      extra(isoDay(i * 29), [1, 3, 2][i % 3] as number, 20, `e${i}`),
    );
    const ctx = contextOf();
    const winner = createSteadyEvaluator(ctx)(2.78)[0] ?? null;
    const draft = prepareEventAnalysis(2.78, events, ctx, winner);
    const reports: number[] = [];
    const withProgress = searchEventCombo(draft, ctx, undefined, (f) =>
      reports.push(f),
    );
    const without = searchEventCombo(draft, ctx);
    expect(reports.length).toBeGreaterThan(1);
    expect(reports.every((f, i) => i === 0 || f >= (reports[i - 1] ?? 0))).toBe(
      true,
    );
    expect(reports.every((f) => f >= 0 && f <= 1)).toBe(true);
    expect(reports.at(-1)).toBe(1);
    expect(withProgress.combo?.cost).toBe(without.combo?.cost);
    expect(withProgress.combo?.choice).toEqual(without.combo?.choice);
    expect(withProgress.nodesUsed).toBe(without.nodesUsed);
  }, 60_000);

  test("違う時点で手持ちが同じになった経路を、同じ状態として捨てない", () => {
    // 以前は、同じ状態の表の鍵に期間の番号がなく、別の時点で手持ちが同じになった経路を同じとみなして
    // 安い案を捨て、24,670円を「調べ終えた最安」として出していた（最安は24,480円）。
    const events = [
      extra("2026-12-10", 14, 2, "a"),
      extra("2027-01-23", 7, 30, "b"),
      extra("2027-02-16", 7, 1, "c"),
      extra("2027-03-19", 14, 2, "d"),
      extra("2027-04-26", 14, 8, "e"),
      extra("2027-05-28", 14, 15, "f"),
      extra("2027-06-19", 14, 1, "g"),
      extra("2027-07-04", 7, 15, "h"),
    ];
    const ctx = contextOf({
      extraToppings: [custom("b5", 5, days(30), 600)],
    });
    const analysis = analyze(12.5, events, ctx);
    expect(yen(analysis.combo?.cost ?? 0)).toBe(24480);
  }, 60_000);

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
      expectSameAsBruteForce(avg, events, ctx);
    },
  );

  test("1円単位の補充、小数容量、次の期間にかかる使い放題でも総当たりと一致する", () => {
    const ctx = contextOf({
      primeRequired: true,
      extraToppings: [
        custom("fraction", 1.37, days(7), 107),
        custom("long", Number.POSITIVE_INFINITY, days(4), 331),
      ],
    });
    expectSameAsBruteForce(0.3, [extra(isoDay(1), 1, 0.5)], ctx);
    expectSameAsBruteForce(
      2.78,
      [extra(isoDay(0), 1, 4), extra(isoDay(3), 2, 5)],
      ctx,
    );
    expectSameAsBruteForce(
      1,
      [
        extra(isoDay(0), 1, 1),
        extra(isoDay(8), 1, 2),
        extra(isoDay(364), 1, 1),
      ],
      ctx,
    );
  }, 60000);

  test("年末の需要まで残る容量がある場合も、補充した案を残す", () => {
    expectSameAsBruteForce(
      0.3,
      [
        extra(isoDay(0), 1, 1),
        extra(isoDay(10), 1, 2),
        extra(isoDay(364), 1, 1),
      ],
      contextOf(),
    );
  }, 60000);

  test("乱数で作った入力でも、分枝限定法の結果が総当たりと一致する", () => {
    // 追加の使い放題（2〜4日間）・小容量のトッピング・プライム必要を混ぜ、イベントを置く。
    const random = seeded(20261214);
    const pick = <T>(values: readonly T[]) =>
      values[Math.floor(random() * values.length)] as T;
    for (let n = 0; n < 24; n++) {
      const extraToppings: Topping[] = [];
      if (random() < 0.5) {
        extraToppings.push(
          custom(
            `u${n}`,
            Number.POSITIVE_INFINITY,
            days(pick([2, 3, 4])),
            pick([200, 300, 450, 700]),
          ),
        );
      }
      if (random() < 0.3) {
        extraToppings.push(
          custom(
            `b${n}`,
            pick([2, 5]),
            days(pick([3, 7, 365])),
            pick([100, 300, 600]),
          ),
        );
      }
      const ctx = contextOf({ primeRequired: random() < 0.25, extraToppings });
      const avg = pick([0.3, 0.5, 1, 2.78, 4, 6.4, 12.5]);
      // 総当たりは期間の数の指数で増えるので、イベントは1〜2件にする（3件以上は固定の例で確かめる）。
      const count = random() < 0.8 ? 2 : 1;
      let day = Math.floor(random() * 60);
      const events: UsageEvent[] = [];
      for (let i = 0; i < count; i++) {
        events.push(
          extra(
            isoDay(day),
            pick([1, 1, 2, 3]),
            pick([1, 3, 8, 15, 30, 60]),
            `e${i}`,
          ),
        );
        day += pick([2, 3, 4, 5, 10, 40, 120]) + 3;
      }
      expectSameAsBruteForce(avg, events, ctx);
    }
  }, 120_000);
});

describe("極端な入力", () => {
  test("1日に10万GBでも上限なしに数え、不足を無視しない", () => {
    const analysis = analyze(
      2.78,
      [extra("2026-12-01", 1, 100_000)],
      contextOf(),
    );
    // 3GB（30日間）のままなら33,334本以上買う（以前は1日1万本で打ち切り、約990万円と表示していた）。
    expect(analysis.normalWinner?.key).toBe("rep:3g30");
    expect(analysis.normalWinner?.sim.shortageGb).toBe(0);
    expect(analysis.normalWinner?.buysPerYear).toBeGreaterThanOrEqual(33_334);
    for (const row of analysis.rows) {
      if (row.kind === "strategy") {
        expect(row.evaluation.sim.shortageGb).toBe(0);
      }
    }
  }, 60_000);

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

/** 2026-12-01 から n 日後の日付。 */
const isoDay = (n: number) =>
  new Date(Date.UTC(2026, 11, 1 + n)).toISOString().slice(0, 10);

/** 再現できる乱数（線形合同法）。 */
const seeded = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
};

const expectSameAsBruteForce = (
  avg: number,
  events: readonly UsageEvent[],
  ctx: PlanContext,
) => {
  const analysis = analyze(avg, events, ctx);
  const expected = bruteForceCombo(avg, events, ctx);
  const found = analysis.combo;
  expect(
    found && [yen(found.cost), found.buys, found.boughtGb, found.order],
  ).toEqual(
    expected && [
      yen(expected.cost),
      expected.buys,
      expected.boughtGb,
      expected.order,
    ],
  );
};

/** 総当たりで使う期間ごとの選び方。 */
type BruteOption =
  | { kind: "absorb" }
  | { kind: "unlimited"; topping: RollingTopping; days: number[] }
  | { kind: "bucket"; injections: readonly ScheduledPurchase[] };

/**
 * 併用案を、元の買い方 × 期間ごとの選び方の全組み合わせで調べる（テスト用の素朴な実装）。
 * 使い放題の候補（跳ね分の大きい日から k 日、k = 1〜全日）は探索とは別に作り、同じ購入になる候補も除かない。
 * 専用トッピングの候補（跳ね分だけを回したときの購入の先頭 k 本）は探索と同じものを使う。
 */
const bruteForceCombo = (
  avg: number,
  events: readonly UsageEvent[],
  ctx: PlanContext,
): RankKey | null => {
  const built = buildEventDaily(avg, events, ctx.horizonStart);
  const profile = profileOfDaily(built.daily, built.exact);
  const normal = evenProfile(built.normalDailyGb, built.daily.length, avg);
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
  const shared = spikeOptionsOf(spikeGroups, ctx);
  const unlimited = ctx.toppings
    .filter(isRolling)
    .filter((t) => !Number.isFinite(t.capacityGb));
  const options: BruteOption[][] = spikeGroups.map((group, g) => {
    const rankedDays = group.excess
      .map((value, i) => ({ day: group.from + i, value }))
      .filter(({ value }) => value > CAPACITY_EPSILON_GB)
      .sort((a, b) => b.value - a.value || a.day - b.day);
    const list: BruteOption[] = [{ kind: "absorb" }];
    for (const topping of unlimited) {
      for (let k = 1; k <= rankedDays.length; k++) {
        list.push({
          kind: "unlimited",
          topping,
          days: rankedDays
            .slice(0, k)
            .map(({ day }) => day)
            .sort((a, b) => a - b),
        });
      }
    }
    for (const option of shared[g] ?? []) {
      if (option.kind === "bucket") {
        list.push({ kind: "bucket", injections: option.injections });
      }
    }
    return list;
  });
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
      const option = options[g]?.[choice[g] as number] as BruteOption;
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
  // 順位表（上位 EVENT_RANKING_LIMIT 件）に入らない併用案と、既にある買い方と同じ中身の案は出さない。
  const shown = ranked.slice(0, EVENT_RANKING_LIMIT).map(rankKeyOf);
  const maxCost =
    ranked[EVENT_RANKING_LIMIT - 1]?.annualCost ?? Number.POSITIVE_INFINITY;
  let best: RankKey | null = null;
  const choice: number[] = [];
  const visit = (g: number) => {
    if (g < spikeGroups.length) {
      for (let c = 0; c < (options[g]?.length ?? 1); c++) {
        choice[g] = c;
        visit(g + 1);
      }
      return;
    }
    if (choice.every((c) => c === 0)) return;
    const injections = injectionsOf(choice);
    if (!injections) return;
    for (const base of bases.values()) {
      const sim = simulate(profile, {
        scheduled: [...base.policy.scheduled, ...injections],
        fill: base.policy.fill,
      });
      const key: RankKey = {
        cost: sim.cost + base.primeCost,
        buys: sim.buys,
        boughtGb: sim.boughtGb,
        order: base.order + 0.5,
      };
      if (
        sim.shortageGb > CAPACITY_EPSILON_GB ||
        (base.policy.scheduled.length === 0 && sim.fillBuys === 0) ||
        Math.round(key.cost) >= Math.round(base.annualCost) ||
        Math.round(key.cost) > Math.round(maxCost) ||
        shown.some((other) => samePurchasesAs(key, other))
      ) {
        continue;
      }
      if (!best || compareRankKeys(key, best) < 0) best = key;
    }
  };
  visit(0);
  const last = shown[EVENT_RANKING_LIMIT - 1];
  return best && last && compareRankKeys(best, last) >= 0 ? null : best;
};

test("年初のイベントが終わってから手持ちが尽きる場合も、補充の要る最安案を残す", () => {
  const ctx = contextOf({
    primeRequired: true,
    extraToppings: [custom("small", 1.25, days(365), 120)],
  });
  // 1320GBを年初に2本置くと補充が起きない。使い放題を先に買う経路は残る。
  const result = analyze(
    200,
    [
      extra("2026-12-01", 3, 0.5),
      extra("2026-12-06", 4, 15),
      extra("2026-12-13", 1, 12),
      extra("2026-12-15", 1, 60),
      extra("2026-12-18", 3, 0.5),
      extra("2026-12-24", 2, 2),
      extra("2026-12-28", 4, 45),
      extra("2027-01-04", 1, 8),
    ],
    ctx,
  );
  expect(result.combo).toMatchObject({
    cost: 86030,
    buys: 7,
    boughtGb: 2640,
    base: { key: "rep:unl24" },
  });
  expect(result.nodesUsed).toBeLessThan(10000);
});
