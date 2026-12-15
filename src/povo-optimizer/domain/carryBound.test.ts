import { createCarryBound } from "./carryBound";
import { div, type Exact, units } from "./exact";
import {
  advanceSim,
  cloneSimState,
  initialSimState,
  profileOfDaily,
  type ScheduledPurchase,
  scheduledOf,
} from "./simulate";
import type { RollingTopping } from "./types";

const fill: RollingTopping = {
  id: "single",
  name: "補充",
  capacityGb: 1,
  period: { kind: "days", days: 1 },
  price: 101,
  origin: "custom",
};
const groups = [
  { from: 0, choices: [[]] },
  { from: 1, choices: [[]] },
];
const profile = profileOfDaily([1, 1]);

test("年末まで賄える1本で補充が起きない枝だけを除く", () => {
  const check = createCarryBound(groups, profile, 1000, [fill.price])(
    { scheduled: [], fill },
    1000,
  );
  const state = initialSimState();
  const lot = {
    expiry: 2,
    remaining: 3,
    unlimited: false,
    price: 200,
    capacityGb: 3,
    validity: 2,
  };
  state.lots.push(lot);
  expect(check(0, state, 1000, 0)).toBe(false);
  lot.expiry = 1;
  expect(check(0, state, 1000, 0)).not.toBe(false);
  lot.expiry = 2;
  state.result.fillBuys = 1;
  expect(check(0, state, 1000, 0)).not.toBe(false);
});

test.each([1, 9, 11, 101, 10000000])(
  "補充が%s円でも、ちょうど2本買える予算を除かない",
  (price) => {
    const check = createCarryBound(groups, profile, 2 * price, [price])(
      { scheduled: [], fill: { ...fill, price } },
      2 * price,
    );
    for (const visited of [0, 100, 3000, 9000]) {
      const testCandidate = check(0, initialSimState(), 2 * price, visited);
      expect(
        testCandidate === false ? false : testCandidate(0, 2 * price),
      ).toBe(true);
    }
  },
);

test("3日使い放題で高使用日を賄っても7日分には足りない予算を除く", () => {
  const pass: RollingTopping = {
    ...fill,
    capacityGb: Number.POSITIVE_INFINITY,
    period: { kind: "days", days: 3 },
  };
  const small: RollingTopping = {
    ...fill,
    id: "small",
    capacityGb: 0.07,
    period: { kind: "days", days: 7 },
  };
  const check = createCarryBound(
    [
      {
        from: 0,
        choices: [[], [scheduledOf(pass, 0, 3)]],
      },
      {
        from: 2,
        // 日数だけの表では、この少量品と使い放題1本で足りるように見える。
        choices: [[], [scheduledOf(small, 2, 9)]],
      },
    ],
    profileOfDaily([30, 0.6, 0.6, 0.6, 0.6, 0.6, 0.01]),
    303,
    [101],
  )({ scheduled: [], fill: pass }, 303);
  for (const budget of [202, 303]) {
    const testCandidate = check(0, initialSimState(), budget, 0);
    expect(testCandidate !== false && testCandidate(0, budget)).toBe(
      budget === 303,
    );
  }
});

/* ============ 下限表は、実際に賄えた買い方を落とさない ============ */

const randomOf = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

const toppingOf = (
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
  origin: "custom",
});

/**
 * 乱数で作った使用量・候補・元の買い方を実際にシミュレーションし、各期間の始めの状態と
 * 「その後に実際に払った額」を下限表に渡す。実際に賄えた買い方なので、どの表も落としてはいけない。
 * 日量・容量は2進で割り切れない値（0.1、0.07、1/3 など）にして、ちょうど使い切る場合も含める。
 */
const feasibleCase = (seed: number) => {
  const r = randomOf(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)] as T;
  const days = 40;
  const normal = pick([0.1, 0.07, 0.3, 1, 3.33]);
  const daily = new Array<number>(days).fill(normal);
  const starts = [3 + Math.floor(r() * 4), 14 + Math.floor(r() * 4), 26];
  for (const from of starts) {
    const length = 1 + Math.floor(r() * 5);
    const extra = pick([0.1, 0.3, 0.7, 1.1, 2.9, 10]);
    for (let d = from; d < from + length; d++)
      daily[d] = Math.round((normal + extra) * 100) / 100;
  }
  const scale = 3000;
  const profile = profileOfDaily(daily, {
    scale,
    // 3分の1など、0.01GB 単位にならない日量も混ぜる。
    daily: daily.map((gb) =>
      r() < 0.2 ? div(units(gb, scale), 3) : units(gb, scale),
    ),
  });
  const products = [
    toppingOf("a", pick([0.3, 0.7, 1, 3]), pick([1, 2, 7]), pick([7, 33, 101])),
    toppingOf("b", pick([2.1, 5, 20]), pick([3, 7, 30]), pick([95, 330, 990])),
    toppingOf("u", Number.POSITIVE_INFINITY, pick([1, 2, 5]), pick([90, 330])),
  ];
  const fill = pick(products);
  const base =
    r() < 0.4
      ? [scheduledOf(toppingOf("y", pick([1, 6, 30]), 40, 500), 0, 40)]
      : [];
  const carryGroups = starts.map((from, g) => {
    const end = starts[g + 1] ?? days;
    const choices: ScheduledPurchase[][] = [[]];
    for (let i = 0; i < 4; i++) {
      const topping = pick(products);
      const count = 1 + Math.floor(r() * 3);
      const purchases: ScheduledPurchase[] = [];
      let day = from + Math.floor(r() * 2);
      for (let k = 0; k < count && day < end; k++) {
        purchases.push(
          scheduledOf(
            topping,
            day,
            day + topping.period.days,
            1 + Math.floor(r() * 2),
          ),
        );
        day += 1 + Math.floor(r() * topping.period.days);
      }
      choices.push(purchases);
    }
    return { from, choices };
  });
  const choice = carryGroups.map((group) =>
    Math.floor(r() * group.choices.length),
  );
  return { profile, days, fill, base, carryGroups, choice };
};

test("実際に賄えた買い方を、どの下限表も落とさない", () => {
  let checked = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const { profile, days, fill, base, carryGroups, choice } =
      feasibleCase(seed);
    const policy = { scheduled: base, fill };
    const costOf = (ps: readonly ScheduledPurchase[]) =>
      ps.reduce((sum, p) => sum + p.price * (p.count ?? 1), 0);
    const state = initialSimState();
    const first = (carryGroups[0] as (typeof carryGroups)[number]).from;
    advanceSim(state, profile, { scheduled: base, fill }, first);
    const snapshots = carryGroups.map((group, g) => {
      const snapshot = cloneSimState(state);
      const chosen = group.choices[choice[g] as number] ?? [];
      advanceSim(
        state,
        profile,
        { scheduled: chosen, fill },
        carryGroups[g + 1]?.from ?? days,
      );
      return snapshot;
    });
    const total = state.result.cost;
    // 予定購入も補充もない買い方は、探索でも案として除く。
    if (base.length === 0 && state.result.fillBuys === 0) continue;
    const prices = [
      fill.price,
      ...carryGroups.flatMap((g) => g.choices.flat().map((p) => p.price)),
    ];
    const check = createCarryBound(
      carryGroups,
      profile,
      total,
      prices,
    )(policy, total);
    // 探索が長引いたときに足す表もすべて使う（visited を大きくして何度か呼ぶ）。
    for (const visited of [0, 100, 3000, 9000, 9000, 9000, 9000, 9000]) {
      for (const [g, snapshot] of snapshots.entries()) {
        const group = carryGroups[g] as (typeof carryGroups)[number];
        const money = total - snapshot.result.cost;
        const candidate = check(g, snapshot, money, visited);
        const passed =
          candidate !== false &&
          candidate(
            choice[g] as number,
            money - costOf(group.choices[choice[g] as number] ?? []),
          );
        if (!passed)
          throw new Error(`seed ${seed} 期間 ${g} visited ${visited}`);
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(1000);
});

describe("2進で割り切れない量がちょうど釣り合う場合", () => {
  // 1日 0.1GB を30日（合計 3GB）。補充は買えない予算にして、手持ちだけで賄えるかを見る。
  const flat = profileOfDaily(new Array<number>(30).fill(0.1));
  const single = [{ from: 0, choices: [[]] }];
  const lotOf = (
    remaining: number,
    expiry: number,
    deadline: Exact = expiry,
  ) => ({
    deadline,
    expiry,
    remaining,
    unlimited: false,
    price: 100,
    capacityGb: remaining,
    validity: 30,
  });
  const passes = (lots: ReturnType<typeof lotOf>[], visited: number) => {
    const check = createCarryBound(single, flat, 1000, [fill.price])(
      { scheduled: [], fill },
      1000,
    );
    const state = initialSimState();
    state.lots.push(...lots);
    // 補充は購入済みとし、「補充が少なくとも1本要る」条件を外す。
    state.result.fillBuys = 1;
    let result = true;
    // 探索が長引いたときに足す表も作らせる。
    for (let i = 0; i < 8; i++) {
      const candidate = check(0, state, 0, visited);
      result = candidate !== false && candidate(0, 0);
    }
    return result;
  };

  test.each([0, 9000])(
    "ちょうど賄える手持ちは落とさない（%s 回目）",
    (visited) => {
      expect(passes([lotOf(3, 30)], visited)).toBe(true);
      // 端数の期限（29.5日）までの 2.95GB と、残り半日の 0.05GB。
      expect(
        passes([lotOf(2.95, 29.5, { n: 59, d: 2 }), lotOf(0.05, 30)], visited),
      ).toBe(true);
    },
  );

  test("0.01GB 足りない手持ちは落とす", () => {
    expect(passes([lotOf(2.99, 30)], 0)).toBe(false);
    expect(
      passes([lotOf(2.95, 29.5, { n: 59, d: 2 }), lotOf(0.04, 30)], 0),
    ).toBe(false);
    // 期限が半日早いと、同じ残量でも最後の半日を賄えない。
    expect(passes([lotOf(3, 29.5, { n: 59, d: 2 })], 0)).toBe(false);
  });
});
