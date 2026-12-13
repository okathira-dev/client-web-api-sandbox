import {
  advanceSim,
  evenProfile,
  finishSim,
  initialSimState,
  profileOfDaily,
  purchaseTimesOf,
  scheduledOf,
  simulate,
} from "./simulate";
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

const g3d30 = rolling("3g30", 3, 30, 990);
const unl24 = rolling("unl24", Number.POSITIVE_INFINITY, 1, 330);

describe("使用量", () => {
  test("同じ値が続く日をまとめる", () => {
    expect(profileOfDaily([1, 1, 2, 2, 2, 0]).segments).toEqual([
      { from: 0, to: 2, rate: 1 },
      { from: 2, to: 5, rate: 2 },
      { from: 5, to: 6, rate: 0 },
    ]);
  });

  test("数値でない・負の使用量は0として扱う", () => {
    expect(
      profileOfDaily([Number.NaN, -1, Number.POSITIVE_INFINITY]).segments,
    ).toEqual([{ from: 0, to: 3, rate: 0 }]);
  });
});

describe("シミュレーション", () => {
  test("有効期間は購入時から数え、期限の時刻に残量は失効する", () => {
    // 1日0.05GB：3GBは60日もつが、30日で期限切れになり1.5GBが失効する。
    const result = simulate(
      evenProfile(0.05, 60),
      { scheduled: [], fill: g3d30 },
      { record: true },
    );
    expect(result.buys).toBe(2);
    expect(result.purchases.flatMap(purchaseTimesOf)).toEqual([0, 30]);
    expect(result.wasteGb).toBeCloseTo(3, 9);
  });

  test("尽きた時点で買い直し、期限は購入時刻からずれていく", () => {
    // 1日0.4GB：3GBは7.5日で尽きる。購入は0, 7.5, 15, …日。
    const result = simulate(
      evenProfile(0.4, 30),
      { scheduled: [], fill: g3d30 },
      { record: true },
    );
    expect(result.purchases.flatMap(purchaseTimesOf)).toEqual([
      0, 7.5, 15, 22.5,
    ]);
    expect(result.wasteGb).toBe(0);
  });

  test("使い放題が最優先で、その間は容量を消費しない", () => {
    const result = simulate(profileOfDaily([1, 10, 1]), {
      scheduled: [
        scheduledOf(rolling("base", 2, 365, 100), 0, 365),
        scheduledOf(unl24, 1, 2),
      ],
      fill: null,
    });
    // 1日目の10GBは使い放題で賄い、ベースの2GBで0日目と2日目を賄う。
    expect(result.shortageGb).toBe(0);
    expect(result.cost).toBe(430);
  });

  test("期限の早いバケットから使う", () => {
    const long = rolling("long", 5, 365, 0);
    const short = rolling("short", 5, 4, 0);
    const result = simulate(evenProfile(1, 20), {
      scheduled: [scheduledOf(long, 0, 365), scheduledOf(short, 0, 4)],
      fill: null,
    });
    // 期限4日の5GBを先に使い（4GB使って1GB失効）、次に365日の5GBを使う。
    // 逆の順なら期限4日の5GBがまるごと失効する。
    expect(result.wasteGb).toBeCloseTo(1, 9);
    expect(result.shortageGb).toBeCloseTo(11, 9);
  });

  test("集計の終わりより後も使える残量は失効に数えない", () => {
    const result = simulate(evenProfile(0.05, 10), {
      scheduled: [],
      fill: g3d30,
    });
    expect(result.wasteGb).toBe(0);
  });

  test("補充トッピングがなければ不足量を返す", () => {
    const result = simulate(evenProfile(1, 10), { scheduled: [], fill: null });
    expect(result.shortageGb).toBeCloseTo(10, 9);
    expect(result.buys).toBe(0);
  });

  test("大量の補充も上限なしで正しく数える（1日に10万GB、3GBずつ）", () => {
    const result = simulate(profileOfDaily([100_000]), {
      scheduled: [],
      fill: g3d30,
    });
    expect(result.buys).toBe(33_334);
    expect(result.cost).toBe(33_334 * 990);
    expect(result.shortageGb).toBe(0);
  });

  test("途中まで進めた状態から再開しても、一度に回した結果と同じ", () => {
    const profile = profileOfDaily([0.3, 0.3, 5, 0.3, 0.3, 0.3, 2, 0.3]);
    const policy = {
      scheduled: [scheduledOf(rolling("b", 2, 365, 500), 0, 365)],
      fill: g3d30,
    };
    const whole = simulate(profile, policy);
    const state = initialSimState();
    advanceSim(state, profile, policy, 3);
    advanceSim(state, profile, { ...policy, scheduled: [] }, 6);
    advanceSim(state, profile, { ...policy, scheduled: [] }, 8);
    const resumed = finishSim(state, profile);
    expect(resumed.cost).toBe(whole.cost);
    expect(resumed.buys).toBe(whole.buys);
    expect(resumed.wasteGb).toBeCloseTo(whole.wasteGb, 9);
  });
});
