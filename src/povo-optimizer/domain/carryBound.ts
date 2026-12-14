/**
 * 期間の始めに必要な手持ちの下限。予算を決め、後ろから順に表を作る。
 *
 * 日量を一定値で頭打ちにしても、元の需要を賄える買い方なら必ず賄える。
 * 各購入の貢献は容量と有効期間中の需要の小さい方まで。重複も使えるとみなす。
 * 区切り t 以降の必要量から候補の貢献を引き、t 以降の各区切りでの最大を取る。
 * どの区切りで不足しても賄えないためで、候補間では最小を取る。区切りごとに
 * 別の買い方を許すので、これで求めた必要量は実際に必要な手持ちを超えない。
 *
 * まず期間だけで区切り、補充はいつでも使えるものとする。探索が長引く場合に限り、
 * 補充の有効期間を考慮し、イベントのない日にも区切りを入れた表を追加する。
 *
 * 頭打ちの値ごとの表は、それぞれに都合のよい別の買い方で最小を取るので緩い。同じ買い方が
 * どの頭打ちでも賄える必要があるので、頭打ちごとの需要の重み付き和（重みは0以上）でも賄える。
 * 貢献も頭打ちごとの上限の重み付き和で見積もり、この和の表も加える。
 */
import { CAPACITY_EPSILON_GB } from "../consts/model";
import {
  type ScheduledPurchase,
  type SimPolicy,
  type SimState,
  TIME_EPSILON,
  type UsageProfile,
} from "./simulate";

type Purchases = readonly ScheduledPurchase[];
export type CarryGroup = {
  from: number;
  /** 候補番号順の購入列。前の使い放題によって先頭が変わる場合の購入列は末尾に加える。 */
  choices: readonly Purchases[];
};
type Demand = {
  days: number;
  at: (time: number) => number;
  margin: number;
  /** 容量 capacity のロットが時刻 a〜b の需要に使える量の上限（混合では頭打ちごとの重み付き和）。 */
  credit: (capacity: number, a: number, b: number) => number;
  unit: (capacity: number, days: number) => number;
  fillAmount: (
    capacity: number,
    days: number,
    start: number,
    end: number,
    cut: number,
  ) => number;
};
/**
 * 日量の頭打ち。数のときはその値で頭打ちにした需要。[頭打ち, 重み] の並びのときは、それぞれで
 * 頭打ちにした需要の重み付き和（どの頭打ちでも賄える買い方は、重み付き和でも賄えるので必要条件）。
 */
type CapSpec = number | readonly (readonly [number, number])[];
type Row = Float64Array;
type Item = { cost: number; supply: Row };
type Table = { rows: Row[]; items: Item[]; start: number; minimum: Row };
type Test = (candidate: number, money: number) => boolean;
type Prepare = (g: number, state: SimState, money: number) => Test | false;
/** 表1枚と、前の見直しからこの表を調べた状態の数（calls）・この表が落とした状態と候補の数（hits）。 */
type Check = { check: Prepare; calls: number; hits: number };

const MAX_CELLS = 10_000;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * 予算の表の刻み。価格の最大公約数の倍数にすると、価格を刻みで切り捨てても精度を失わない
 * （標準のトッピングだけなら10円）。どんな刻みでも切り捨てなので下限としては正しい。
 */
const stepOf = (limit: number, cells: number, prices: readonly number[]) => {
  const unit =
    prices
      .filter((price) => Number.isInteger(price) && price > 0)
      .reduce(gcd, 0) || 1;
  return unit * Math.max(1, Math.ceil(limit / (cells * unit)));
};
// 詳細表1枚の主な配列を約32MB以内に収める目安。精度を落とす場合も支出を切り捨てる。
const MAX_VALUES = 4_000_000;
/**
 * 表の効き目を見直す間隔（調べた状態の数）。表は前から順に調べるので、hits は「前の表がどれも
 * 通したものを、この表が落とした回数」になる。間隔の間に1回も落とさなかった表は、その元の買い方の
 * 探索では外し、残りはよく落とす順に並べ直す。どの表を外しても下限としては正しく、変わるのは速さだけ。
 */
const CHECK_REVIEW_INTERVAL = 16_384;

const demandOf = (profile: UsageProfile, spec: CapSpec): Demand => {
  if (typeof spec !== "number") {
    const parts = spec.map(([cap, w]) => ({ w, d: demandOf(profile, cap) }));
    const sum = (f: (d: Demand) => number) =>
      parts.reduce((v, p) => v + p.w * f(p.d), 0);
    return {
      days: profile.days,
      at: (t) => sum((d) => d.at(t)),
      margin: sum((d) => d.margin),
      credit: (capacity, a, b) => sum((d) => d.credit(capacity, a, b)),
      unit: (capacity, n) => sum((d) => d.unit(capacity, n)),
      fillAmount: (capacity, n, start, end, cut) =>
        sum((d) => d.fillAmount(capacity, n, start, end, cut)),
    };
  }
  const cap = spec;
  const { days } = profile;
  const rates = new Float64Array(days);
  for (const segment of profile.segments)
    rates.fill(Math.min(cap, segment.rate), segment.from, segment.to);
  const sums = new Float64Array(days + 1);
  for (let i = 0; i < days; i++)
    sums[i + 1] = (sums[i] as number) + (rates[i] as number);
  const total = sums[days] as number;
  const at = (t: number) => {
    if (t >= days) return total;
    const i = Math.floor(t);
    return (sums[i] as number) + (t - i) * (rates[i] as number);
  };
  // 日付・区間の境界で前後 TIME_EPSILON 日を使わない場合と、許容する不足分を
  // 下限から差し引く。各日につき始端と終端の両方を見込み、積算の丸めにも余裕を取る。
  const margin = 16 * (TIME_EPSILON * total + days * CAPACITY_EPSILON_GB);
  return {
    days,
    at,
    margin,
    credit: (capacity, a, b) => Math.min(capacity, Math.max(0, at(b) - at(a))),
    unit: (capacity, n) => Math.min(capacity, cap * n, total),
    fillAmount: (capacity, n, start, end, cut) => {
      let usage = 0;
      for (let t = start; t <= end; t++)
        usage = Math.max(usage, at(t + n) - at(Math.max(t, cut)));
      return Math.min(usage, capacity);
    },
  };
};

const supplyOf = (d: Demand, ps: Purchases, t: number) => {
  let amount = 0;
  for (const p of ps) {
    amount += d.credit(
      p.capacityGb * (p.count ?? 1),
      Math.max(t, p.day),
      p.expiryDay,
    );
  }
  return amount;
};

const heldAt = (d: Demand, state: SimState, t: number) => {
  let amount = 0;
  for (const lot of state.lots) {
    if (lot.expiry > t) amount += d.credit(lot.remaining, t, lot.expiry);
  }
  return amount;
};

// 支出ごとに切り捨てた和は予算を切り捨てた値を超えない。単価も必ず整数の添字にする。
const priceOf = (ps: Purchases, step: number) =>
  Math.floor(ps.reduce((sum, p) => sum + p.price * (p.count ?? 1), 0) / step);

const cutsOf = (groups: readonly CarryGroup[], days: number, span: number) => {
  const cuts: number[] = [];
  const starts = groups.map((group, g) => {
    const index = cuts.length;
    const end = groups[g + 1]?.from ?? days;
    for (let t = group.from; t < end; t += span) cuts.push(t);
    return index;
  });
  return { cuts, starts };
};

/**
 * 区間内で補充を繰り返せるものとする。補充の開始時刻を動かしたとき、有効期間中の
 * 需要は整数時刻の間で線形なので、最大値は両端を含む整数時刻のどれかで取る。
 * これは有効日数が整数であること（トッピングの入力検証で保証）に依る。
 */
const addFill = (
  rows: Row[],
  cuts: number[],
  j: number,
  d: Demand,
  fill: NonNullable<SimPolicy["fill"]>,
  step: number,
) => {
  const start = cuts[j] as number;
  const end = cuts[j + 1] ?? d.days;
  const price = Math.floor(fill.price / step);
  for (let k = cuts.length - 1; k >= j; k--) {
    const cut = cuts[k] as number;
    if (cut >= end + fill.period.days) continue;
    const amount = d.fillAmount(
      fill.capacityGb,
      fill.period.days,
      start,
      end,
      cut,
    );
    const row = (rows[k] as Row).slice();
    const later = rows[k + 1];
    for (let b = price; b < row.length; b++) {
      row[b] = Math.min(
        row[b] as number,
        Math.max(0, (row[b - price] as number) - amount, later?.[b] ?? 0),
      );
    }
    rows[k] = row;
  }
};

/** 1期間につき1候補だけ選ぶ。支出が多く全区切りで貢献が小さいものは下限表だけで省く。 */
const addChoices = (
  rows: Row[],
  items: Item[],
  start: number,
  size: number,
) => {
  const next = rows.map((row) => row.slice()); // 吸収
  const work = new Float64Array(size);
  const seen: Row[] = [];
  for (const { cost, supply } of [...items].sort((a, b) => a.cost - b.cost)) {
    if (
      cost >= size ||
      seen.some((other) =>
        other.every((v, k) => k < start || v >= (supply[k] as number)),
      )
    )
      continue;
    seen.push(supply);
    let k = rows.length - 1;
    while (k >= start && !supply[k]) k--;
    if (k < start) continue;
    const later = rows[k + 1];
    if (later) work.set(later);
    else work.fill(0);
    for (; k >= start; k--) {
      const row = rows[k] as Row,
        out = next[k] as Row;
      const amount = supply[k] as number;
      for (let b = 0; b < size - cost; b++) {
        const need = Math.max(work[b] as number, (row[b] as number) - amount);
        work[b] = need;
        if (need < (out[b + cost] as number)) out[b + cost] = need;
      }
    }
  }
  return next;
};

const buildTables = (
  groups: readonly CarryGroup[],
  d: Demand,
  cuts: number[],
  starts: number[],
  size: number,
  step: number,
  fill: SimPolicy["fill"],
) => {
  const tables: Table[] = [];
  let rows: Row[] = [];
  for (let j = cuts.length - 1; j >= 0; j--) {
    const usage = d.at(cuts[j + 1] ?? d.days) - d.at(cuts[j] as number);
    rows = rows.slice();
    const first = new Float64Array(size);
    for (let b = 0; b < size; b++) first[b] = usage + (rows[j + 1]?.[b] ?? 0);
    rows[j] = first;
    if (fill) addFill(rows, cuts, j, d, fill, step);
    const g = starts.indexOf(j);
    if (g < 0) continue;
    const items = (groups[g] as CarryGroup).choices.map((ps) => ({
      cost: priceOf(ps, step),
      supply: Float64Array.from(cuts, (t) => supplyOf(d, ps, t)),
    }));
    const next = addChoices(rows, items, j, size);
    tables[g] = { rows, items, start: j, minimum: next[j] as Row };
    rows = next;
  }
  return tables;
};

const detailedTest = (
  groups: readonly CarryGroup[],
  profile: UsageProfile,
  policy: SimPolicy,
  limit: number,
  cap: CapSpec,
  prices: readonly number[],
): Prepare | null => {
  const d = demandOf(profile, cap);
  const { cuts, starts } = cutsOf(groups, d.days, cap === 3 ? 5 : 8);
  // 表が大きすぎる場合は粗くする。補充が0セルになる場合はこの下限自体を使わない。
  const cells = Math.max(
    1,
    Math.min(MAX_CELLS, Math.floor(MAX_VALUES / (groups.length * cuts.length))),
  );
  const step = stepOf(limit, cells, [
    ...prices,
    ...(policy.fill ? [policy.fill.price] : []),
  ]);
  if (policy.fill && policy.fill.price < step) return null;
  const size = 1 + Math.floor(limit / step);
  const tables = buildTables(groups, d, cuts, starts, size, step, policy.fill);
  const scheduled = groups.map((group) => {
    const ps = policy.scheduled.filter((p) => p.day >= group.from);
    return Float64Array.from(cuts, (t) => supplyOf(d, ps, t));
  });
  return (g, state, money) => {
    const { rows, start, items, minimum } = tables[g] as Table;
    const fixed = scheduled[g] as Row;
    const first = cuts[start] as number;
    if (
      (minimum[Math.floor(money / step)] ?? 0) >
      (fixed[start] as number) + heldAt(d, state, first) + d.margin
    )
      return false;
    // 期限より後の区切りにこのロットを加える必要はない。
    const supply = fixed.slice();
    for (const lot of state.lots) {
      for (
        let k = start;
        k < cuts.length && (cuts[k] as number) < lot.expiry;
        k++
      ) {
        supply[k] =
          (supply[k] as number) +
          d.credit(lot.remaining, cuts[k] as number, lot.expiry);
      }
    }
    return (c, left) => {
      const b = Math.floor(left / step);
      const amounts = (items[c] as Item).supply;
      for (let k = start; k < cuts.length; k++) {
        if (
          ((rows[k] as Row)[b] ?? 0) >
          (supply[k] as number) + (amounts[k] as number) + d.margin
        )
          return false;
      }
      return true;
    };
  };
};

/** 元の買い方に依存しない表。補充は先にまとめて買ってもよいと緩和する。 */
const volumeTable = (
  groups: readonly CarryGroup[],
  profile: UsageProfile,
  step: number,
  size: number,
  cap: CapSpec,
) => {
  const d = demandOf(profile, cap);
  const rows: Row[] = [];
  const amounts: number[][] = [];
  const usage: number[] = [];
  let next = new Float64Array(size);
  for (let g = groups.length - 1; g >= 0; g--) {
    const group = groups[g] as CarryGroup;
    const demand = d.at(groups[g + 1]?.from ?? d.days) - d.at(group.from);
    usage[g] = demand;
    rows[g] = next;
    const current = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
    const items = group.choices.map((ps) => ({
      cost: priceOf(ps, step),
      amount: supplyOf(d, ps, group.from),
    }));
    amounts[g] = items.map((item) => item.amount);
    let max = -1;
    for (const { cost, amount } of items.sort(
      (a, b) => a.cost - b.cost || b.amount - a.amount,
    )) {
      if (amount <= max) continue;
      max = amount;
      for (let b = cost; b < size; b++) {
        const need = Math.max(0, (next[b - cost] as number) + demand - amount);
        if (need < (current[b] as number)) current[b] = need;
      }
    }
    next = current;
  }
  return (policy: SimPolicy): Prepare => {
    const fill = policy.fill;
    const price = fill ? Math.floor(fill.price / step) : size;
    const unit = fill ? d.unit(fill.capacityGb, fill.period.days) : 0;
    const scheduled = groups.map(({ from }) =>
      supplyOf(
        d,
        policy.scheduled.filter((p) => p.day >= from),
        from,
      ),
    );
    return (g, state) => {
      const mandatory =
        !policy.scheduled.length && !state.result.fillBuys ? 1 : 0;
      const available =
        (scheduled[g] as number) +
        heldAt(d, state, (groups[g] as CarryGroup).from) +
        d.margin -
        (usage[g] as number);
      const row = rows[g] as Row;
      const credit = amounts[g] as number[];
      return (c, left) => {
        const b = Math.floor(left / step);
        if (!price || b >= size) return true;
        const held = available + (credit[c] as number);
        for (let n = mandatory; n * price <= b; n++) {
          if ((row[b - n * price] as number) <= held + n * unit) return true;
        }
        return false;
      };
    };
  };
};

/** 量と時間の重み付き和の表で、時間の側に掛ける相対の重み。 */
const MIX_WEIGHTS = [1, 0.3, 3];

const levels: { after: number; cap: CapSpec }[] = [
  { after: 100, cap: Number.POSITIVE_INFINITY },
  { after: 3000, cap: 1 },
  { after: 9000, cap: 3 },
];

/**
 * 表を作る時期は速度だけに影響する。前処理の負担を避け、小さな探索は簡単な表だけで済ませる。
 * prices は買う可能性のあるトッピングの価格（表の刻みを決めるのに使う）。
 */
export const createCarryBound = (
  groups: readonly CarryGroup[],
  profile: UsageProfile,
  limit: number,
  prices: readonly number[],
) => {
  const choicePrices = groups.flatMap((group) =>
    group.choices.flatMap((ps) => ps.map((p) => p.price)),
  );
  const allPrices = [...prices, ...choicePrices];
  const step = stepOf(limit, MAX_CELLS, allPrices);
  const size = 1 + Math.floor(limit / step);
  const low = Math.min(
    ...profile.segments.filter((s) => s.rate > 0).map((s) => s.rate),
  );
  const caps = new Set([
    Number.POSITIVE_INFINITY,
    low,
    Math.max(1, low),
    Math.max(3, low),
    Math.max(10, low),
  ]);
  // 量（頭打ちなし）と時間（最小日量で頭打ち）を別々に見ると、それぞれに強い別の買い方を選べてしまう。
  // 同じ買い方が両方を満たす必要があるので、重み付き和の表も足す（ラグランジュ緩和）。
  // 重みは、時間の需要の合計が量の需要の合計の k 倍になる値。
  const ratio =
    demandOf(profile, Number.POSITIVE_INFINITY).at(profile.days) /
    Math.max(1e-9, demandOf(profile, low).at(profile.days));
  const mixes: CapSpec[] = MIX_WEIGHTS.map(
    (k) =>
      [
        [Number.POSITIVE_INFINITY, 1],
        [low, k * ratio],
      ] as const,
  );
  const shared = Array.from([...caps, ...mixes] as CapSpec[], (cap) =>
    volumeTable(groups, profile, step, size, cap),
  );
  const demand = demandOf(profile, Number.POSITIVE_INFINITY);
  // 詳細表を作る時期（探索が長引いたときだけ作る）。
  const stages = [
    ...levels,
    ...mixes.map((cap, i) => ({ after: i === 0 ? 100 : 3000, cap })),
  ].sort((a, b) => a.after - b.after);
  return (policy: SimPolicy, baseLimit: number) => {
    const checks: Check[] = shared.map((make) => ({
      check: make(policy),
      calls: 0,
      hits: 0,
    }));
    let sinceReview = 0;
    let level = 0;
    return (
      g: number,
      state: SimState,
      money: number,
      visited: number,
    ): Test | false => {
      const from = (groups[g] as CarryGroup).from;
      // 年末まで残る1本だけで全需要を賄える。追加購入しても補充は発生しないので、
      // 予定購入なし・補充なしの案を除く条件に必ず当たる。
      if (
        !policy.scheduled.length &&
        !state.result.fillBuys &&
        state.lots.some(
          (lot) =>
            lot.expiry >= profile.days &&
            lot.remaining >
              demand.at(profile.days) - demand.at(from) + demand.margin,
        )
      )
        return false;
      const stage = stages[level];
      if (stage && visited >= stage.after) {
        level++;
        const test = detailedTest(
          groups,
          profile,
          policy,
          baseLimit,
          stage.cap,
          allPrices,
        );
        if (test) checks.unshift({ check: test, calls: 0, hits: 0 });
      }
      if (++sinceReview >= CHECK_REVIEW_INTERVAL) {
        sinceReview = 0;
        for (let i = checks.length - 1; i >= 0; i--) {
          const entry = checks[i] as Check;
          // ほとんど調べていない表（前の表が先に落とす、作ったばかり）は判断しない。
          if (entry.calls >= CHECK_REVIEW_INTERVAL / 2 && entry.hits === 0)
            checks.splice(i, 1);
        }
        checks.sort(
          (a, b) =>
            b.hits / Math.max(1, b.calls) - a.hits / Math.max(1, a.calls),
        );
        for (const entry of checks) {
          entry.calls = 0;
          entry.hits = 0;
        }
      }
      const tests: { entry: Check; test: Test }[] = [];
      for (const entry of checks) {
        entry.calls++;
        const test = entry.check(g, state, money);
        if (!test) {
          entry.hits++;
          return false;
        }
        tests.push({ entry, test });
      }
      return (candidate, left) => {
        for (const { entry, test } of tests) {
          if (!test(candidate, left)) {
            entry.hits++;
            return false;
          }
        }
        return true;
      };
    };
  };
};

export type CarryBound = ReturnType<typeof createCarryBound>;
