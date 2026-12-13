import type { ScheduledPurchase } from "./simulate";
import {
  candidateCounts,
  type SpikeOption,
  uniformPathsOf,
} from "./spikeCombo";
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
