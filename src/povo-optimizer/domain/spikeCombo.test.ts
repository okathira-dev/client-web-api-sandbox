import { contextOf } from "./__fixtures__/context";
import { createComboBound } from "./comboBound";
import {
  profileOfDaily,
  type ScheduledPurchase,
  scheduledOf,
} from "./simulate";
import {
  candidateCounts,
  createComboSearch,
  type SpikeOption,
  spikeComboFor,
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
  const groups = [
    {
      from: 0,
      to: 1,
      excess: [1, 0.0000005],
      daysWithExcess: 2,
      totalExcessGb: 1.0000005,
    },
    { from: 3, to: 3, excess: [1], daysWithExcess: 1, totalExcessGb: 1 },
  ];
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
