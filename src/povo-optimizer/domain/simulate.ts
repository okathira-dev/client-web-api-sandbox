/**
 * 連続時間のシミュレーション（統一バケットモデル）。
 *
 * 時刻は日を単位とする実数で、d 日目は [d, d+1)。使用量は日ごとに一定の速さ（GB/日）で減る。
 * 1回の購入は「残量（GB、使い放題は Infinity）」と「期限（時刻）」だけを持つバケット。
 * - 予定された購入（年1回のベース、サブスクの配信、突発用の追加バケット）はその日の始めに買う。
 * - 残量がすべて尽きた時点で補充トッピングを買う（ジャストインタイム）。
 *   有効期間はpovoの数え方どおり購入時から24時間単位なので、期限は「購入時刻＋日数」。
 * - 消費はpovoの規定どおり、使い放題が最優先（その間は容量を消費しない）、次に期限が早いバケットから。
 * - 期限を迎えたバケットの残量は失効として数える（使い放題は集計から除く）。
 *
 * 補充だけで使い続ける区間では、尽きるか期限切れになるたびに同じ間隔で買い直すので、
 * その区間の本数はまとめて数える。購入の本数に上限はない。
 */

import { DAYS_PER_MONTH } from "../consts/model";
import {
  add,
  compare,
  div,
  type Exact,
  mul,
  quotient,
  sub,
  units,
  valueOfExact,
} from "./exact";
import type { RollingTopping } from "./types";

/** 探索下限を保守的にする余裕（日）。シミュレーションの判定には使わない。 */
export const TIME_EPSILON = 1e-9;

/** [from, to) の間、1日あたり rate GB を使う。 */
export type UsageSegment = { from: number; to: number; rate: number };

/** 期間 [0, days) の使用量。区間は隙間なく昇順に並ぶ。 */
export type UsageProfile = {
  days: number;
  segments: readonly UsageSegment[];
  scale?: number;
  rates?: Exact[];
};

/** 日ごとの使用量（GB/日）から、同じ値が続く日をまとめた使用量を作る。 */
export const profileOfDaily = (
  daily: readonly number[],
  exact?: { scale: number; daily: Exact[] },
): UsageProfile => {
  const segments: UsageSegment[] = [];
  const scale = exact?.scale ?? 3000;
  const rates: Exact[] = [];
  daily.forEach((value, day) => {
    const rate = Number.isFinite(value) && value > 0 ? value : 0;
    const last = segments[segments.length - 1];
    const amount = exact?.daily[day] ?? units(rate, scale);
    if (
      last &&
      last.rate === rate &&
      compare(amount, rates[rates.length - 1] as Exact) === 0
    )
      last.to = day + 1;
    else {
      segments.push({ from: day, to: day + 1, rate });
      rates.push(amount);
    }
  });
  return { days: daily.length, segments, scale, rates };
};

/** 一定ペースの使用量。 */
export const evenProfile = (
  dailyGb: number,
  days: number,
  monthly?: number,
): UsageProfile => ({
  days,
  scale: 3000,
  rates: [
    monthly === undefined
      ? units(Math.max(0, dailyGb), 3000)
      : div(units(monthly, 3000), DAYS_PER_MONTH),
  ],
  segments: days > 0 ? [{ from: 0, to: days, rate: Math.max(dailyGb, 0) }] : [],
});

export type ScheduledPurchase = {
  /** 購入する日（その日の始めに買う）。 */
  day: number;
  /** 期限（この日の始めに失効する）。 */
  expiryDay: number;
  /** 1本あたりの容量。 */
  capacityGb: number;
  /** 1本あたりの価格。 */
  price: number;
  toppingId: string;
  /** 同じ日に買う本数（省略時は1本）。 */
  count?: number;
};

export type SimPolicy = {
  scheduled: readonly ScheduledPurchase[];
  fill: RollingTopping | null;
};

/** 購入の記録。補充を同じ間隔でまとめて買った場合は count 本を interval 日おきに買う。 */
export type SimPurchase = {
  at: number;
  exactAt?: Exact;
  exactInterval?: Exact;
  toppingId: string;
  price: number;
  role: "scheduled" | "fill";
  count: number;
  interval: number;
};

export type SimResult = {
  cost: number;
  buys: number;
  fillBuys: number;
  fillCost: number;
  boughtGb: number;
  wasteGb: number;
  /** 補充トッピングがなく賄えなかった量。0 より大きければ、その買い方では使用量を賄えない。 */
  shortageGb: number;
  /**
   * 集計の終わりに残っていて、その後も使えるバケットの見積もり額。翌年に持ち越す分の目安で、
   * 1本ごとに「価格 × min(残量の割合, 残りの有効期間の割合)」とする（使い放題は残りの有効期間の割合）。
   */
  carryOverValue: number;
  /** record を指定したときだけ記録する。 */
  purchases: SimPurchase[];
};

export type SimOptions = {
  /** 購入の記録を残す（集計だけなら不要）。 */
  record?: boolean;
};

export type Lot = {
  ticks?: Exact;
  deadline?: Exact;
  remaining: number;
  expiry: number;
  unlimited: boolean;
  /** 持ち越しの見積もり用：このバケットの代金・購入時の容量・有効期間（日）。 */
  price: number;
  capacityGb: number;
  validity: number;
};

export const scheduledOf = (
  topping: { id: string; capacityGb: number; price: number },
  day: number,
  expiryDay: number,
  count = 1,
): ScheduledPurchase => ({
  day,
  expiryDay,
  capacityGb: topping.capacityGb,
  price: topping.price,
  toppingId: topping.id,
  count,
});

/** 記録した購入を1本ずつの購入時刻に展開する。 */
export const purchaseTimesOf = (purchase: SimPurchase): number[] =>
  Array.from(
    { length: purchase.count },
    (_, i) => purchase.at + i * purchase.interval,
  );

/** 途中から再開できるシミュレーションの状態。 */
export type SimState = {
  t: number;
  boughtHundredths: Exact;
  segment: number;
  lots: Lot[];
  result: SimResult;
};

export const initialSimState = (): SimState => ({
  t: 0,
  boughtHundredths: 0,
  segment: 0,
  lots: [],
  result: {
    cost: 0,
    buys: 0,
    fillBuys: 0,
    fillCost: 0,
    boughtGb: 0,
    wasteGb: 0,
    shortageGb: 0,
    carryOverValue: 0,
    purchases: [],
  },
});

export const cloneSimState = (state: SimState): SimState => ({
  t: state.t,
  boughtHundredths: state.boughtHundredths,
  segment: state.segment,
  lots: state.lots.slice(),
  result: { ...state.result, purchases: [...state.result.purchases] },
});

/**
 * 状態を時刻 until まで進める。scheduled には、まだ買っていない予定のうち until より前のものを渡す。
 * until の日の始めの予定は、次に進めるときに買う。
 */
export const advanceSim = (
  state: SimState,
  profile: UsageProfile,
  policy: SimPolicy,
  until: number,
  options: SimOptions = {},
): void => {
  const end = Math.min(until, profile.days);
  const { segments } = profile;
  const scale = profile.scale ?? 3000;
  const scheduled =
    policy.scheduled.length < 2
      ? policy.scheduled
      : policy.scheduled
          .filter((purchase) => purchase.day < end)
          .sort((a, b) => a.day - b.day);
  const record = options.record ?? false;
  const fill = policy.fill;
  const result = state.result;

  const account = (
    purchase: Omit<SimPurchase, "price"> & {
      price: number;
      capacityGb: number;
    },
  ) => {
    const { count, price, capacityGb, role } = purchase;
    result.cost += price * count;
    result.buys += count;
    if (Number.isFinite(capacityGb)) {
      state.boughtHundredths = add(
        state.boughtHundredths,
        mul(units(capacityGb, 100), count),
      );
      result.boughtGb = valueOfExact(state.boughtHundredths) / 100;
    }
    if (role === "fill") {
      result.fillBuys += count;
      result.fillCost += price * count;
    }
    if (record) {
      result.purchases.push({
        at: purchase.at,
        exactAt: purchase.exactAt,
        exactInterval: purchase.exactInterval,
        toppingId: purchase.toppingId,
        price,
        role,
        count,
        interval: purchase.interval,
      });
    }
  };

  const lots = state.lots;
  let t: Exact = state.t;
  let next = 0;
  let segment = state.segment;

  while (compare(t, end) < 0) {
    // その日の始めに予定された購入。
    while (next < scheduled.length) {
      const purchase = scheduled[next] as ScheduledPurchase;
      if (compare(purchase.day, t) > 0) break;
      next += 1;
      const count = purchase.count ?? 1;
      if (count <= 0) continue;
      lots.push({
        ticks: Number.isFinite(purchase.capacityGb)
          ? mul(units(purchase.capacityGb, scale), count)
          : 0,
        deadline: purchase.expiryDay,
        remaining: purchase.capacityGb * count,
        expiry: purchase.expiryDay,
        unlimited: !Number.isFinite(purchase.capacityGb),
        price: purchase.price * count,
        capacityGb: purchase.capacityGb * count,
        validity: purchase.expiryDay - purchase.day,
      });
      account({
        at: purchase.day,
        toppingId: purchase.toppingId,
        price: purchase.price,
        capacityGb: purchase.capacityGb,
        role: "scheduled",
        count,
        interval: 0,
      });
    }

    while (
      segment < segments.length - 1 &&
      compare((segments[segment] as UsageSegment).to, t) <= 0
    )
      segment++;
    const current = segments[segment];
    const inSegment = current && compare(current.to, t) > 0;
    const rate = inSegment
      ? (profile.rates?.[segment] ?? units(current.rate, scale))
      : 0;
    const stop = Math.min(
      end,
      inSegment ? current.to : end,
      scheduled[next]?.day ?? end,
    );
    let boundary: Exact = stop;
    let unlimited = false;
    let first = -1;
    for (let i = 0; i < lots.length; i++) {
      const lot = lots[i] as Lot;
      const expiry = lot.deadline ?? lot.expiry;
      if (compare(expiry, t) <= 0) {
        if (!lot.unlimited) result.wasteGb += lot.remaining;
        lots.splice(i--, 1);
        continue;
      }
      if (compare(expiry, boundary) < 0) boundary = expiry;
      if (lot.unlimited) unlimited = true;
      else if (
        first < 0 ||
        compare(expiry, (lots[first] as Lot).deadline as Exact) < 0
      )
        first = i;
    }
    // 空の状態から使い放題だけを買う間は、日量が正なら購入間隔は常に有効日数。
    // 使い放題1本だけが区間内で切れる場合も、その期限から同じ計算ができる。
    // 購入記録を残す場合は従来と同じ単位で記録するため、下の共通処理を使う。
    if (
      rate !== 0 &&
      !record &&
      fill &&
      fill.period.days === 1 &&
      !Number.isFinite(fill.capacityGb) &&
      (lots.length === 0 ||
        (lots.length === 1 && unlimited && boundary !== stop))
    ) {
      if (lots.length) {
        lots.pop();
        t = boundary;
      }
      let untilNext = Math.min(end, scheduled[next]?.day ?? end);
      // 1日券なら整数日の境界をまたいで買い直しても、区間末と同時に失効する途中購入分が残らない。
      while (
        segment < segments.length - 1 &&
        (segments[segment] as UsageSegment).to < untilNext
      ) {
        const nextRate =
          profile.rates?.[segment + 1] ?? segments[segment + 1]?.rate;
        if (!nextRate) {
          untilNext = (segments[segment] as UsageSegment).to;
          break;
        }
        segment++;
      }
      // 終点は整数なので ceil(終点 - t) = 終点 - floor(t)。
      const validity = fill.period.days;
      const day = typeof t === "number" ? t : quotient(t, 1);
      const count = untilNext - day;
      const deadline = add(t, count);
      const cost = count * fill.price;
      result.buys += count;
      result.fillBuys += count;
      result.cost += cost;
      result.fillCost += cost;
      if (deadline !== untilNext)
        lots.push({
          ticks: 0,
          deadline,
          remaining: Number.POSITIVE_INFINITY,
          expiry: valueOfExact(deadline),
          unlimited: true,
          price: fill.price,
          capacityGb: fill.capacityGb,
          validity,
        });
      t = untilNext;
      continue;
    }
    if (unlimited || rate === 0) {
      t = boundary;
      continue;
    }

    // 境界までに必要な量から順に引く。途中で尽きても時刻への変換は不要。
    let need = mul(rate, sub(boundary, t));
    while (first >= 0) {
      const active = lots[first] as Lot;
      const left = sub(active.ticks as Exact, need);
      if (compare(left, 0) > 0) {
        // 分岐間で共有したロットは変更せず、残量が動いたものだけ差し替える。
        lots[first] = {
          ...active,
          ticks: left,
          remaining: valueOfExact(left) / scale,
        };
        need = 0;
        break;
      }
      lots.splice(first, 1);
      need = sub(0, left);
      if (need === 0) break;
      first = lots.length ? 0 : -1;
      for (let i = 1; i < lots.length; i++) {
        if (
          compare(
            (lots[i] as Lot).deadline as Exact,
            (lots[first] as Lot).deadline as Exact,
          ) < 0
        )
          first = i;
      }
    }
    t = boundary;
    if (need === 0) continue;
    // 手持ちが尽きた後は、元の期限を越えて次の予定・日量変更までまとめて補充できる。
    if (boundary !== stop) need = add(need, mul(rate, sub(stop, boundary)));
    t = stop;
    if (!fill) {
      result.shortageGb += Math.max(
        Number.MIN_VALUE,
        valueOfExact(need) / scale,
      );
      continue;
    }
    const validity = fill.period.days;
    const unlimitedFill = !Number.isFinite(fill.capacityGb);
    const limit = mul(rate, validity);
    const capacity = unlimitedFill ? limit : units(fill.capacityGb, scale);
    const perBuy = compare(capacity, limit) < 0 ? capacity : limit;
    const cycles = quotient(need, perBuy);
    if (cycles > 0) {
      const at = record ? sub(stop, div(need, rate)) : 0;
      const interval = record ? div(perBuy, rate) : 0;
      account({
        at: valueOfExact(at),
        exactAt: at,
        toppingId: fill.id,
        price: fill.price,
        capacityGb: fill.capacityGb,
        role: "fill",
        count: cycles,
        interval: valueOfExact(interval),
        exactInterval: interval,
      });
      if (capacity !== perBuy)
        result.wasteGb +=
          (cycles * valueOfExact(sub(capacity, perBuy))) / scale;
      need = sub(need, mul(cycles, perBuy));
      if (need === 0) continue;
    }
    // 最後の1本だけが次区間に残る。端数の購入時刻と期限も既約分数で保持する。
    const at = sub(stop, div(need, rate));
    const deadline = add(at, validity);
    const ticks = unlimitedFill ? 0 : sub(capacity, need);
    lots.push({
      ticks,
      deadline,
      remaining: unlimitedFill
        ? Number.POSITIVE_INFINITY
        : valueOfExact(ticks) / scale,
      expiry: valueOfExact(deadline),
      unlimited: unlimitedFill,
      price: fill.price,
      capacityGb: fill.capacityGb,
      validity,
    });
    account({
      at: valueOfExact(at),
      exactAt: at,
      toppingId: fill.id,
      price: fill.price,
      capacityGb: fill.capacityGb,
      role: "fill",
      count: 1,
      interval: 0,
    });
  }
  state.t = end;
  state.segment = segment;
};

/** 集計の終わり（時刻 end）に残るバケットの、その後に使える分の見積もり額。 */
const carryOverOf = (lot: Lot, end: number): number => {
  if (lot.validity <= 0) return 0;
  const timeShare = Math.min(1, Math.max(0, (lot.expiry - end) / lot.validity));
  if (lot.unlimited) return lot.price * timeShare;
  if (lot.capacityGb <= 0) return 0;
  const gbShare = Math.min(1, Math.max(0, lot.remaining / lot.capacityGb));
  return lot.price * Math.min(timeShare, gbShare);
};

/**
 * 集計の終わりまでに期限が来る残量を失効に数えて、結果を返す。終わった後も使えるものは失効に数えず、
 * 持ち越しの見積もり額（carryOverValue）に入れる。状態は profile.days まで進めてあること。
 */
export const finishSim = (
  state: SimState,
  profile: UsageProfile,
): SimResult => {
  const result = { ...state.result, carryOverValue: 0 };
  for (const lot of state.lots) {
    if (compare(lot.deadline ?? lot.expiry, profile.days) <= 0) {
      if (!lot.unlimited) result.wasteGb += lot.remaining;
    } else {
      result.carryOverValue += carryOverOf(lot, profile.days);
    }
  }
  return result;
};

export const simulate = (
  profile: UsageProfile,
  policy: SimPolicy,
  options: SimOptions = {},
): SimResult => {
  const state = initialSimState();
  advanceSim(state, profile, policy, profile.days, options);
  return finishSim(state, profile);
};
