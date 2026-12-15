import { contextOf } from "./__fixtures__/context";
import { createComboBound } from "./comboBound";
import { buildEventDaily, type UsageEvent } from "./events";
import { units } from "./exact";
import {
  profileOfDaily,
  type ScheduledPurchase,
  scheduledOf,
} from "./simulate";
import {
  candidateCounts,
  createComboSearch,
  type SpikeGroup,
  type SpikeOption,
  spikeComboFor,
  spikeGroupsOf,
  spikeOptionsOf,
  uniformPathsOf,
} from "./spikeCombo";
import { evaluateLiteral, type LiteralEvaluation } from "./strategies";
import type { RollingTopping } from "./types";

const rolling = (
  id: string,
  capacityGb: number,
  days: number,
  price: number,
): RollingTopping => ({
  id,
  name: id,
  capacityGb,
  period: { kind: "days", days },
  price,
  origin: "catalog",
});

const unl = rolling("unl", Number.POSITIVE_INFINITY, 1, 330);
const g3 = rolling("3g30", 3, 30, 990);
const noInjections: ScheduledPurchase[] = [];

const event = (
  start: string,
  days: number,
  totalGb: number,
  mode: UsageEvent["mode"] = "extra",
): UsageEvent => ({
  id: `${start}-${days}`,
  label: start,
  start,
  days,
  mode,
  totalGb,
});

/** どの日も跳ねている期間。 */
const groupOf = (from: number, excess: number[]): SpikeGroup => ({
  from,
  to: from + excess.length - 1,
  excess,
  exact: { scale: 3000, daily: excess.map((gb) => units(gb, 3000)) },
  spikeDays: excess.map((_, i) => from + i),
  daysWithExcess: excess.length,
  totalExcessGb: excess.reduce((sum, gb) => sum + gb, 0),
});

/** 期間の候補のうち、使い放題（id）を置く日の一覧。 */
const unlimitedDaysOf = (options: readonly SpikeOption[], id: string) =>
  options.flatMap((option) =>
    option.kind === "unlimited" && option.topping.id === id
      ? [option.days]
      : [],
  );

describe("一部だけ別に買う候補の数", () => {
  test("小さい数はすべて、大きい数は間引いて調べ、最後は必ず全部にする", () => {
    expect(candidateCounts(10, 4, 1.5)).toEqual([1, 2, 3, 4, 6, 9, 10]);
    expect(candidateCounts(3, 4, 1.5)).toEqual([1, 2, 3]);
    expect(candidateCounts(0, 4, 1.5)).toEqual([]);
  });
});

describe("全期間で同じ選び方をする案", () => {
  test("トッピングごとに、各期間の「全部を別に買う」選び方を選ぶ。ない期間は吸収", () => {
    const options: SpikeOption[][] = [
      [
        { kind: "absorb" },
        { kind: "unlimited", topping: unl, days: [0], full: false },
        { kind: "unlimited", topping: unl, days: [0, 1], full: true },
        { kind: "bucket", topping: g3, injections: noInjections, full: true },
      ],
      [
        { kind: "absorb" },
        { kind: "unlimited", topping: unl, days: [40], full: true },
      ],
    ];
    expect(uniformPathsOf(options)).toEqual([
      [2, 1],
      [3, 0],
    ]);
  });
});

test("残量の小数第7位で次の補充の要否が変わる経路をまとめない", () => {
  const profile = profileOfDaily([1, 0.0000005, 0.9999999, 1]);
  const initial = rolling("initial", 2, 4, 500);
  const fill = rolling("fill", 1, 7, 390);
  const daily = rolling("daily", Number.POSITIVE_INFINITY, 1, 100);
  const base = {
    ...(evaluateLiteral(profile, contextOf())[0] as LiteralEvaluation),
    policy: { scheduled: [scheduledOf(initial, 0, 4)], fill },
    primeCost: 0,
    annualCost: 1280,
  };
  const groups = [groupOf(0, [1, 0.0000005]), groupOf(3, [1])];
  const options: SpikeOption[][] = [
    [
      { kind: "absorb" },
      { kind: "unlimited", topping: daily, days: [0], full: false },
      { kind: "unlimited", topping: daily, days: [0, 1], full: true },
    ],
    [{ kind: "absorb" }],
  ];
  // 最後の1GBを使う前に0.9999996GBと1.0000001GBが残る。前者だけ補充が必要。
  const search = createComboSearch(
    1300,
    createComboBound(profile, groups, [initial, fill, daily]),
  );
  const combo = spikeComboFor(base, profile, groups, options, search);
  expect(combo?.choice).toEqual([2, 0]);
  expect(combo?.cost).toBe(700);
});

describe("跳ねた日と使い放題を置く日は、厳密な日量で決める", () => {
  test("数学的に同じ跳ね分は、別のイベントから来ても早い日から選ぶ", () => {
    // 0.7GB÷1日 と 2.1GB÷3日 はどちらも1日 0.7GB。浮動小数では 2.1 / 3 の方が大きくなり、
    // その順で並べると1日目より先に2日目を選んでしまう。
    expect(2.1 / 3).toBeGreaterThan(0.7);
    const ctx = contextOf();
    const built = buildEventDaily(
      2.78,
      [event("2026-12-01", 1, 0.7), event("2026-12-02", 3, 2.1)],
      ctx.horizonStart,
    );
    const groups = spikeGroupsOf(built);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.spikeDays).toEqual([0, 1, 2, 3]);
    const [options = []] = spikeOptionsOf(groups, ctx);
    expect(unlimitedDaysOf(options, "unl24")).toEqual([
      [0],
      [0, 1],
      [0, 1, 2],
      [0, 1, 2, 3],
    ]);
  });

  test("跳ね分が大きい日から選び、同じ大きさの日は早い順にする", () => {
    const ctx = contextOf();
    // 3日目だけ 1.1GB÷1日 を重ねる。残りは 3.3GB÷3日 と 7.7GB÷7日 で、どれも1日 1.1GB。
    const built = buildEventDaily(
      18.6,
      [
        event("2026-12-01", 3, 3.3),
        event("2026-12-04", 7, 7.7),
        event("2026-12-03", 1, 1.1),
      ],
      ctx.horizonStart,
    );
    const [options = []] = spikeOptionsOf(spikeGroupsOf(built), ctx);
    expect(unlimitedDaysOf(options, "unl24").slice(0, 4)).toEqual([
      [2],
      [0, 2],
      [0, 1, 2],
      [0, 1, 2, 3],
    ]);
  });

  test("普段と同じ日量の日は跳ねた日にせず、わずかでも多い日は跳ねた日にする", () => {
    const ctx = contextOf();
    // 月 5.1GB は1日 0.17GB。その日の合計を 0.17GB に指定しても普段と同じ日量だが、
    // 浮動小数の差は 0 より大きくなる。
    expect(0.17 - 5.1 / 30).toBeGreaterThan(0);
    const same = buildEventDaily(
      5.1,
      [event("2026-12-01", 1, 0.17, "total")],
      ctx.horizonStart,
    );
    expect(spikeGroupsOf(same)).toEqual([]);
    // 合計指定で普段より下げた日量に追加を重ねると、跳ね分は 1e-9GB より小さくなりうる。
    // 12/19 は 2.18/19 + 2.23/23 + 1.96/29 + 6.15/31 − 14.33/30 ≈ 8.5e-10GB だけ多い。
    const built = buildEventDaily(
      14.33,
      [
        event("2026-12-01", 19, 2.18, "total"),
        event("2026-12-19", 23, 2.23),
        event("2026-11-21", 29, 1.96),
        event("2026-12-19", 31, 6.15),
      ],
      ctx.horizonStart,
    );
    const [group] = spikeGroupsOf(built);
    expect(group?.spikeDays[0]).toBe(18);
    expect(group?.excess[18]).toBeGreaterThan(0);
    expect(group?.excess[18]).toBeLessThan(1e-9);
    expect(group?.excess.slice(0, 18)).toEqual(new Array(18).fill(0));
    // 跳ね分が最も小さい日なので、使い放題を置く日には最後に加わる。
    const days = unlimitedDaysOf(
      spikeOptionsOf(group ? [group] : [], ctx)[0] ?? [],
      "unl24",
    );
    expect(days[days.length - 1]).toContain(18);
    expect(days[days.length - 2]).not.toContain(18);
  });
});
