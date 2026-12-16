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
 *
 * 表は浮動小数の誤差に頼らない。日量は厳密な値から整数の単位に直し、必要量に入る側は切り捨て、
 * 購入が使える量に入る側は切り上げる。表の計算は足し算・引き算・min・max だけで、必要量について
 * 単調増加、使える量について単調減少なので、表の値は真の値（単位に直したもの）を超えない。
 * 整数どうしの計算なので丸めも起きない。浮動小数で持つ手持ちの残量と端数の期限だけは、誤差より
 * 大きい幅で使える量の多い側に寄せる。
 */
import { compare, mul, quotient, units } from "./exact";
import {
  type Lot,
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
  /**
   * choices と同じ並び。その購入列だけで（補充なしで）年末まで賄える、最初の照合点の番号。
   * 照合点 k より前の使用量を別の手持ちで賄ったとして、k から年末まで不足しなければ k 以下。
   * どの照合点からも賄えなければ Infinity。
   */
  covers?: readonly number[];
};
/**
 * 需要と、購入が使える量の上限。量はどれも整数の単位で返す。at は必要量の側（真の値以下）、
 * credit・unit・fillAmount は供給できる量の側（真の値以上）に寄せてある。容量と残量は GB で渡す。
 */
type Demand = {
  days: number;
  /** 1 GB あたりの単位の数（重み付き和では NaN）。 */
  perGb: number;
  /** 時刻 0 から整数の時刻 time までの需要。 */
  at: (time: number) => number;
  /** 容量 capacity のロットが時刻 a〜b の需要に使える量の上限（混合では頭打ちごとの重み付き和）。 */
  credit: (capacity: number, a: number, b: number) => number;
  /** 時刻 from 以降に買う、有効期間 days 日・容量 capacity のロット1本が使える量の上限。 */
  unit: (capacity: number, days: number, from: number) => number;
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
type Item = { cost: number; supply: Row; failed: number; passed: number };
type Table = { rows: Row[]; items: Item[]; start: number; minimum: Row };
type Test = (candidate: number, money: number) => boolean;
/**
 * reach は、補充をまだ買っていない状態で、手持ちだけで賄える最後の照合点の番号（なければ -1）。
 * covers が reach 以下の購入列を置くと年末まで補充が起きないので、そういう購入列を除いた表で調べる。
 */
type Prepare = (
  g: number,
  state: SimState,
  money: number,
  reach: number,
) => Test | false;
/** 表1枚と、前の見直しからこの表を調べた状態の数（calls）・この表が落とした状態と候補の数（hits）。 */
type Check = { check: Prepare; calls: number; hits: number };

const MAX_CELLS = 10_000;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * 予算の表の刻み。価格の最大公約数の倍数にする（標準のトッピングだけなら10円の倍数）。
 * 刻みが最大公約数そのものなら価格を切り捨てても精度を失わないが、表の大きさの都合で刻みを広げると
 * 価格も切り捨てられ（刻み20円なら390円は380円）、下限はゆるくなる。どんな刻みでも切り捨てなので下限としては正しい。
 */
const stepOf = (limit: number, cells: number, prices: readonly number[]) => {
  const unit =
    prices
      .filter((price) => Number.isInteger(price) && price > 0)
      .reduce(gcd, 0) || 1;
  return unit * Math.max(1, Math.ceil(limit / (cells * unit)));
};
/**
 * 補充を表の中で買う表の刻み。補充は何本も買うので、価格を刻みで切り捨てた分が本数だけ積み重なる。
 * 最小の刻みの2倍までの中から、補充の価格の切り捨てが最も小さい刻み（同じなら細かい方）を選ぶ。
 */
const fillStepOf = (
  limit: number,
  cells: number,
  prices: readonly number[],
  fillPrice: number,
) => {
  const least = stepOf(limit, cells, prices);
  const unit = stepOf(0, 1, prices);
  let best = least;
  for (let step = least; step <= 2 * least; step += unit) {
    if (fillPrice % step < fillPrice % best) best = step;
  }
  return best;
};
// 詳細表1枚の主な配列を約32MB以内に収める目安。精度を落とす場合も支出を切り捨てる。
const MAX_VALUES = 4_000_000;
/**
 * 表の効き目を見直す間隔（調べた状態の数）。表は前から順に調べるので、hits は「前の表がどれも
 * 通したものを、この表が落とした回数」になる。間隔の間に1回も落とさなかった表は、その元の買い方の
 * 探索では外し、残りはよく落とす順に並べ直す。どの表を外しても下限としては正しく、変わるのは速さだけ。
 */
const CHECK_REVIEW_INTERVAL = 16_384;

/**
 * 表の中の量は整数（1 GB を perGb 単位とする）で持つ。需要の合計がこの数ほどになる単位を選ぶ。
 * 表の値は需要の合計以下、供給の和は 2^53 より十分小さいか表の値よりはるかに大きいので、
 * 表の足し算・引き算・比較は丸めなしで行える。
 */
const UNIT_TOTAL = 2 ** 34;
/**
 * 浮動小数で持つ量（容量・残量）を単位の数に直すときの係数。浮動小数に直したときの相対誤差
 * （2^-50 未満）より大きく動かしてから切り上げ・切り捨てるので、真の値以上・以下になる。
 */
const ROUND_UP = 1 + 2 ** -40;
const ROUND_DOWN = 1 - 2 ** -40;

/** 需要の合計がおよそ UNIT_TOTAL 単位になる、1 GB あたりの単位の数（1以上の整数）。 */
const perGbOf = (totalGb: number) =>
  Math.min(2 ** 40, Math.max(1, Math.round(UNIT_TOTAL / totalGb) || 1));

const capped = new WeakMap<UsageProfile, Map<string, Demand>>();

/** 日量を cap で頭打ちにした需要の合計（GB、単位を決めるための目安）。 */
const roughTotalOf = (profile: UsageProfile, cap: number) => {
  let total = 0;
  for (const segment of profile.segments)
    total += Math.min(cap, segment.rate) * (segment.to - segment.from);
  return total;
};

/**
 * 日量を cap で頭打ちにした需要。日量は厳密な値（profile.rates）から、必要量の側は切り捨て、
 * 供給できる量の側は切り上げた整数にする。頭打ちの値はどれを選んでも下限として正しいので、
 * 単位の整数倍に丸めた値を頭打ちとする。単位（1 GB あたりの数、1以上の整数）はどの値でも正しく、
 * 決めるのは表の細かさだけ。
 */
const cappedDemandOf = (
  profile: UsageProfile,
  cap: number,
  perGb = perGbOf(roughTotalOf(profile, cap)),
): Demand => {
  const key = `${cap}/${perGb}`;
  const cached = capped.get(profile)?.get(key);
  if (cached) return cached;
  const { days, segments } = profile;
  const scale = profile.scale ?? 3000;
  const limit = Number.isFinite(cap)
    ? Math.max(1, Math.round(cap * perGb))
    : Number.POSITIVE_INFINITY;
  const low = new Float64Array(days);
  const high = new Float64Array(days);
  segments.forEach((segment, i) => {
    const rate = mul(profile.rates?.[i] ?? units(segment.rate, scale), perGb);
    const floor = quotient(rate, scale);
    const ceil = compare(mul(floor, scale), rate) < 0 ? floor + 1 : floor;
    low.fill(Math.min(limit, floor), segment.from, segment.to);
    high.fill(Math.min(limit, ceil), segment.from, segment.to);
  });
  // need は必要量の側（切り捨て）、most は供給できる量の側（切り上げ）の累計。
  const need = new Float64Array(days + 1);
  const most = new Float64Array(days + 1);
  for (let i = 0; i < days; i++) {
    need[i + 1] = (need[i] as number) + (low[i] as number);
    most[i + 1] = (most[i] as number) + (high[i] as number);
  }
  const total = most[days] as number;
  const from = (t: number) =>
    most[Math.min(days, Math.max(0, Math.floor(t)))] as number;
  // 端数の時刻までの累計は、その日の分を切り上げる（積の丸めは1単位より小さい）。
  const until = (t: number) => {
    if (t >= days) return total;
    if (t <= 0) return 0;
    const i = Math.floor(t);
    if (i === t) return most[i] as number;
    return Math.min(
      most[i + 1] as number,
      (most[i] as number) + Math.floor((t - i) * (high[i] as number)) + 1,
    );
  };
  const unitsOf = (gb: number) => Math.ceil(gb * perGb * ROUND_UP);
  const demand: Demand = {
    days,
    perGb,
    at: (t) => need[Math.min(t, days)] as number,
    credit: (capacity, a, b) =>
      Math.min(unitsOf(capacity), Math.max(0, until(b) - from(a))),
    unit: (capacity, n, start) => {
      // 有効期間中の需要は、開始時刻について整数時刻の間で線形なので、最大は整数時刻で取る
      // （有効日数が整数のとき。addFill と同じ理由）。
      let usage = Math.min(Math.ceil(limit * n), total - from(start));
      if (Number.isInteger(n) && Number.isInteger(start)) {
        let best = 0;
        for (let t = start; t < days; t++)
          best = Math.max(best, until(t + n) - (most[t] as number));
        usage = Math.min(usage, best);
      }
      return Math.min(unitsOf(capacity), usage);
    },
    fillAmount: (capacity, n, start, end, cut) => {
      let usage = 0;
      if (Number.isInteger(n)) {
        for (let t = start; t <= end; t++)
          usage = Math.max(usage, until(t + n) - from(Math.max(t, cut)));
      } else {
        // 有効日数が整数でなければ、買える時刻の範囲の全体で見積もる。
        usage = Math.max(0, until(end + n) - from(Math.max(start, cut)));
      }
      return Math.min(usage, unitsOf(capacity));
    },
  };
  const known = capped.get(profile) ?? new Map<string, Demand>();
  known.set(key, demand);
  capped.set(profile, known);
  return demand;
};

const demandOf = (profile: UsageProfile, spec: CapSpec): Demand => {
  if (typeof spec === "number") return cappedDemandOf(profile, spec);
  // 重みは0以上なら何でも下限として正しい。重みを各頭打ちの単位に含めて（単位は整数に丸める）、
  // 和をそのまま整数で持つ。
  const rough = spec.reduce(
    (sum, [cap, w]) => sum + w * roughTotalOf(profile, cap),
    0,
  );
  const parts = spec.map(([cap, w]) =>
    cappedDemandOf(profile, cap, perGbOf(rough / w)),
  );
  const sum = (f: (d: Demand) => number) => parts.reduce((v, d) => v + f(d), 0);
  return {
    days: profile.days,
    perGb: Number.NaN,
    at: (t) => sum((d) => d.at(t)),
    credit: (capacity, a, b) => sum((d) => d.credit(capacity, a, b)),
    unit: (capacity, n, from) => sum((d) => d.unit(capacity, n, from)),
    fillAmount: (capacity, n, start, end, cut) =>
      sum((d) => d.fillAmount(capacity, n, start, end, cut)),
  };
};

/**
 * ロットの期限（日）。整数の期限はそのまま、端数の期限は浮動小数に直した値に、その誤差より
 * 大きい幅を足して遅く見る（供給できる量の側）。
 */
const expiryOf = (lot: Lot) =>
  typeof lot.deadline === "number" ? lot.deadline : lot.expiry + TIME_EPSILON;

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
    const expiry = expiryOf(lot);
    if (expiry > t) amount += d.credit(lot.remaining, t, expiry);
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
  candidate: for (const { cost, supply } of [...items].sort(
    (a, b) => a.cost - b.cost,
  )) {
    if (cost >= size) continue;
    // この期間より前の列は比較しない。どこか1列でも上回れば次の既存候補を調べる。
    for (const other of seen) {
      let k = start;
      while (k < supply.length && (other[k] as number) >= (supply[k] as number))
        k++;
      if (k === supply.length) continue candidate;
    }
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
    const items = (groups[g] as CarryGroup).choices.map((ps) => {
      const supply = new Float64Array(cuts.length);
      // start より前と、全購入が失効した後の列は使わない。
      let expiry = 0;
      for (const p of ps) expiry = Math.max(expiry, p.expiryDay);
      for (let k = j; k < cuts.length && (cuts[k] as number) < expiry; k++)
        supply[k] = supplyOf(d, ps, cuts[k] as number);
      return { cost: priceOf(ps, step), supply, failed: -1, passed: size };
    });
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
  const step = policy.fill
    ? fillStepOf(
        limit,
        cells,
        [...prices, policy.fill.price],
        policy.fill.price,
      )
    : stepOf(limit, cells, prices);
  if (policy.fill && policy.fill.price < step) return null;
  const size = 1 + Math.floor(limit / step);
  const tables = buildTables(groups, d, cuts, starts, size, step, policy.fill);
  const scheduled = groups.map((group) => {
    const ps = policy.scheduled.filter((p) => p.day >= group.from);
    return Float64Array.from(cuts, (t) => supplyOf(d, ps, t));
  });
  return (g, state, money, _reach) => {
    const { rows, start, items, minimum } = tables[g] as Table;
    const fixed = scheduled[g] as Row;
    const first = cuts[start] as number;
    const held = heldAt(d, state, first);
    if (
      (minimum[Math.floor(money / step)] ?? 0) >
      (fixed[start] as number) + held
    )
      return false;
    // 次の区切りまで手持ちが残らなければ、2列目以降は候補と残り予算だけで決まる。
    // 先頭列で予定と複数ロットを足すときは、加算順を保つため従来どおり1本ずつ加える。
    const second = cuts[start + 1] ?? d.days;
    let supply: Row | undefined;
    for (const lot of state.lots) {
      const expiry = expiryOf(lot);
      if (expiry <= first) continue;
      if (expiry > second || (state.lots.length > 1 && fixed[start] !== 0)) {
        supply = fixed.slice();
        break;
      }
    }
    if (supply) {
      for (const lot of state.lots) {
        const expiry = expiryOf(lot);
        for (
          let k = start;
          k < cuts.length && (cuts[k] as number) < expiry;
          k++
        ) {
          supply[k] =
            (supply[k] as number) +
            d.credit(lot.remaining, cuts[k] as number, expiry);
        }
      }
    }
    const initial = supply
      ? (supply[start] as number)
      : (fixed[start] as number) + held;
    return (c, left) => {
      const b = Math.floor(left / step);
      const item = items[c] as Item;
      const amounts = item.supply;
      if (((rows[start] as Row)[b] ?? 0) > initial + (amounts[start] as number))
        return false;
      // 表の各行は予算に対して単調非増加。初期行の性質は、一定額のシフトと
      // 定数の加減、min・max しか使わない addFill と addChoices でも保たれる。
      // 2列目以降が手持ちなしで通れば、非負の手持ちを加えても通る。
      // 手持ちなしで落ちた予算の再利用は、同じく手持ちなしの場合だけ。
      if (b >= item.passed) return true;
      if (!supply && b <= item.failed) return false;
      const available = supply ?? fixed;
      for (let k = start + 1; k < cuts.length; k++) {
        if (
          ((rows[k] as Row)[b] ?? 0) >
          (available[k] as number) + (amounts[k] as number)
        ) {
          if (!supply) item.failed = b;
          return false;
        }
      }
      if (!supply) item.passed = b;
      return true;
    };
  };
};

/** 手持ちだけで賄える範囲ごとの表（volumeTable）を、表1枚につき何行まで作るか（メモリーの目安）。 */
const MAX_REACH_VALUES = 1_000_000;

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
  const itemsOf = groups.map((group) =>
    group.choices
      .map((ps, i) => ({
        cost: priceOf(ps, step),
        amount: supplyOf(d, ps, group.from),
        cover: group.covers?.[i] ?? Number.POSITIVE_INFINITY,
      }))
      .sort((a, b) => a.cost - b.cost || b.amount - a.amount),
  );
  /** 期間 g の始めに必要な手持ち。next は次の期間の始めに必要な手持ち。cover が reach 以下の購入列は使わない。 */
  const needOf = (g: number, next: Row, reach: number) => {
    const demand = usage[g] as number;
    const current = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
    let max = -1;
    for (const { cost, amount, cover } of itemsOf[g] as {
      cost: number;
      amount: number;
      cover: number;
    }[]) {
      if (amount <= max || cover <= reach) continue;
      max = amount;
      for (let b = cost; b < size; b++) {
        const need = Math.max(0, (next[b - cost] as number) + demand - amount);
        if (need < (current[b] as number)) current[b] = need;
      }
    }
    return current;
  };
  let next = new Float64Array(size);
  for (let g = groups.length - 1; g >= 0; g--) {
    const group = groups[g] as CarryGroup;
    usage[g] = d.at(groups[g + 1]?.from ?? d.days) - d.at(group.from);
    rows[g] = next;
    amounts[g] = group.choices.map((ps) => supplyOf(d, ps, group.from));
    next = needOf(g, next, -1);
  }
  // reach ごとの表。照合点 reach より後は除く購入列がないので、元の表と同じ行を使う。
  const restricted = new Map<number, Row[]>();
  let rowsLeft = Math.floor(MAX_REACH_VALUES / size);
  const hasCovers = groups.map((group) =>
    (group.covers ?? []).some((cover) => Number.isFinite(cover)),
  );
  const rowsFor = (g: number, reach: number): Row => {
    // 除く購入列が期間 g+1〜reach にないなら、元の表と同じ。
    let top = Math.min(reach, groups.length - 1);
    while (top > g && !hasCovers[top]) top--;
    if (top <= g) return rows[g] as Row;
    // 最終期間より後の照合点では、同じ最終行でも除く購入列が増える。
    const key = reach >= groups.length ? reach : top;
    let table = restricted.get(key);
    if (!table) {
      if (rowsLeft < top) return rows[g] as Row;
      rowsLeft -= top;
      table = [];
      table[top] = rows[top] as Row;
      for (let h = top; h > 0; h--)
        table[h - 1] = needOf(h, table[h] as Row, key);
      restricted.set(key, table);
    }
    return table[g] as Row;
  };
  return (policy: SimPolicy): Prepare => {
    const fill = policy.fill;
    const price = fill ? Math.floor(fill.price / step) : size;
    const units = groups.map(({ from }) =>
      fill ? d.unit(fill.capacityGb, fill.period.days, from) : 0,
    );
    const scheduled = groups.map(({ from }) =>
      supplyOf(
        d,
        policy.scheduled.filter((p) => p.day >= from),
        from,
      ),
    );
    return (g, state, _money, reach) => {
      const mandatory =
        !policy.scheduled.length && !state.result.fillBuys ? 1 : 0;
      const available =
        (scheduled[g] as number) +
        heldAt(d, state, (groups[g] as CarryGroup).from) -
        (usage[g] as number);
      const row = reach > g ? rowsFor(g, reach) : (rows[g] as Row);
      const credit = amounts[g] as number[];
      const unit = units[g] as number;
      return (c, left) => {
        if (!fill || !price || Math.floor(left / step) >= size) return true;
        const held = available + (credit[c] as number);
        // 補充の代金は円のまま引く（刻みで切り捨てると、本数が多いほど下限が緩む）。
        for (let n = mandatory; n * fill.price <= left; n++) {
          const b = Math.floor((left - n * fill.price) / step);
          if ((row[b] as number) <= held + n * unit) return true;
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
  const gbOf = (d: Demand) => d.at(profile.days) / d.perGb;
  const ratio =
    gbOf(demandOf(profile, Number.POSITIVE_INFINITY)) /
    Math.max(1e-9, gbOf(demandOf(profile, low)));
  const mixes: CapSpec[] = MIX_WEIGHTS.map(
    (k) =>
      [
        [Number.POSITIVE_INFINITY, 1],
        [low, k * ratio],
      ] as const,
  );
  // 複数日使い放題は高使用日の量をまとめて賄える。量だけ、日数だけでなく、
  // 高使用日を頭打ちにした量と日数の両方を同じ予算で賄えるかも調べる。
  // どの組も非負の重みなので、値の選び方は枝刈りの効き目だけに影響する。
  const cappedMixes: CapSpec[] = [];
  if (
    low < 1 &&
    groups.some((group) =>
      group.choices.some((ps) =>
        ps.some(
          (p) => !Number.isFinite(p.capacityGb) && p.expiryDay - p.day > 1,
        ),
      ),
    )
  ) {
    for (const w of [3, 8])
      cappedMixes.push([
        [0.6, 1],
        [low, w],
      ]);
  }
  const shared = Array.from(
    [...caps, ...mixes, ...cappedMixes] as CapSpec[],
    (cap) => volumeTable(groups, profile, step, size, cap),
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
      reach = -1,
    ): Test | false => {
      const from = (groups[g] as CarryGroup).from;
      // 年末まで残る1本だけで全需要を賄える。追加購入しても補充は発生しないので、
      // 予定購入なし・補充なしの案を除く条件に必ず当たる。期限は整数のものだけを見て
      // （補充を買う前の手持ちは予定購入だけ）、残量は切り捨て、需要は切り上げて比べる。
      if (
        !policy.scheduled.length &&
        !state.result.fillBuys &&
        state.lots.some((lot) => {
          const expiry = lot.deadline ?? lot.expiry;
          return (
            typeof expiry === "number" &&
            expiry >= profile.days &&
            Math.floor(lot.remaining * demand.perGb * ROUND_DOWN) >=
              demand.credit(Number.POSITIVE_INFINITY, from, profile.days)
          );
        })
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
        const test = entry.check(g, state, money, reach);
        if (!test) {
          entry.hits++;
          return false;
        }
        tests.push({ entry, test });
      }
      const covers = reach >= g ? (groups[g] as CarryGroup).covers : undefined;
      return (candidate, left) => {
        // この購入列と手持ちだけで年末まで賄えるので、補充が起きない。
        if (covers && (covers[candidate] as number) <= reach) return false;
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
