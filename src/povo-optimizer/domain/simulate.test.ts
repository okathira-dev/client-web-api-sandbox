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

  test("終わった後も使える分は、残りの容量と期間の割合の小さい方で価値を見積もる", () => {
    // 10日で0.5GB使い、3GBのうち2.5GB（5/6）と30日のうち20日（2/3）が残る。
    const result = simulate(evenProfile(0.05, 10), {
      scheduled: [],
      fill: g3d30,
    });
    expect(result.carryOverValue).toBeCloseTo((990 * 2) / 3, 6);
    // 使い放題は容量を見ず、期間の割合だけで見積もる（2日間のうち1日が残る）。
    const unl48 = rolling("unl48", Number.POSITIVE_INFINITY, 2, 600);
    const half = simulate(profileOfDaily([1]), {
      scheduled: [scheduledOf(unl48, 0, 2)],
      fill: g3d30,
    });
    expect(half.carryOverValue).toBeCloseTo(300, 6);
    // 終わりちょうどに期限が来るものは持ち越さない。
    const expired = simulate(profileOfDaily([1]), {
      scheduled: [scheduledOf(unl24, 0, 1)],
      fill: g3d30,
    });
    expect(expired.carryOverValue).toBe(0);
  });

  test("使い切る時刻が日の変わり目と重なっても、余計に買わない", () => {
    // 1日1/3GBで3GBは9日ちょうどで尽きる。浮動小数の誤差で残る端数のために買い足さない。
    const result = simulate(evenProfile(1 / 3, 27), {
      scheduled: [],
      fill: rolling("3g90", 3, 90, 990),
    });
    expect(result.buys).toBe(3);
    expect(result.shortageGb).toBe(0);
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

describe("厳密な境界判定", () => {
  test.each([0, 3])("使い放題を%d日目に置いても最終日の不足分を買う", (day) => {
    const state = initialSimState();
    const profile = {
      days: 33,
      segments: [
        { from: 0, to: 32, rate: 1.94 / 125 },
        { from: 32, to: 33, rate: 80000 },
      ],
    };
    const fill = rolling("fill", 1, 7, 330);
    const scheduled = [
      scheduledOf(rolling("bucket", 80000.45, 365, 1000), 0, 365),
      scheduledOf(
        rolling("free", Number.POSITIVE_INFINITY, 3, 100),
        day,
        day + 3,
      ),
    ];
    advanceSim(state, profile, { scheduled, fill }, 32);
    expect(state.lots[0]?.remaining).toBe(79999.99992);
    advanceSim(state, profile, { scheduled: [], fill }, 33);
    expect(state.result.cost).toBe(1430);
    expect(state.result.fillBuys).toBe(1);
  });
  test("端数の期限を越えて使い切ると、次の期限にも端数が残る", () => {
    const state = initialSimState();
    const fill = rolling("fill", 5, 1, 100);
    const scheduled = [
      scheduledOf(rolling("one", 1, 1, 100), 0, 1),
      scheduledOf(rolling("half", 0.5, 7, 100), 1, 8),
    ];
    advanceSim(state, profileOfDaily([3, 7]), { scheduled, fill }, 2);
    // 1/3日に補充し、4/3日に失効。さらに1/14日で0.5GBを使い切る。
    expect(state.lots[0]?.expiry).toBe(101 / 42);
    expect(state.lots[0]?.remaining).toBeCloseTo(5 / 6, 12);
  });
  test("0.01GB刻みより細かい日量も正の不足を捨てない", () => {
    expect(
      simulate(evenProfile(1.0000000000000002, 1), {
        scheduled: [],
        fill: rolling("one", 1, 1, 100),
      }).buys,
    ).toBe(2);
  });
});

describe("使い放題のまとめ買い", () => {
  test.each([1, 2, 7])(
    "有効期間%d日で日量の変化・無使用日・予定購入をまたいでも記録時と一致する",
    (validity) => {
      const profile = profileOfDaily([
        3, 7, 0.1, 4, 0, 0, 1, 3, 8, 7, 6, 0, 1, 5,
      ]);
      const policy = {
        scheduled: [
          scheduledOf(rolling("first", 1, 7, 100), 0, 7),
          scheduledOf(rolling("later", 2, 1, 100), 8, 9),
        ],
        fill: rolling("free", Number.POSITIVE_INFINITY, validity, 330),
      };
      const state = initialSimState(),
        recorded = initialSimState();
      for (const end of [1, 4, 7, 11, 14]) {
        const part = {
          ...policy,
          scheduled: policy.scheduled.filter(
            (p) => p.day >= state.t && p.day < end,
          ),
        };
        advanceSim(state, profile, part, end);
        advanceSim(recorded, profile, part, end, { record: true });
        expect(state).toEqual({
          ...recorded,
          result: { ...recorded.result, purchases: [] },
        });
      }
    },
  );
});

test("2日券が日量変更をまたいで区間末ちょうどに失効しても、再開前のロットは一致する", () => {
  const profile = profileOfDaily([1, 2]);
  const policy = {
    scheduled: [],
    fill: rolling("two", Number.POSITIVE_INFINITY, 2, 330),
  };
  const state = initialSimState();
  advanceSim(state, profile, policy, 2);
  expect(state.lots.map((lot) => lot.expiry)).toEqual([2]);
  expect(state.result.fillBuys).toBe(1);
});
