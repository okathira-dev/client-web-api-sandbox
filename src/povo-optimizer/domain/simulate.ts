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

import { CAPACITY_EPSILON_GB } from "../consts/model";
import type { RollingTopping } from "./types";

/** 時刻の比較に使う誤差（日）。 */
export const TIME_EPSILON = 1e-9;

/** [from, to) の間、1日あたり rate GB を使う。 */
export type UsageSegment = { from: number; to: number; rate: number };

/** 期間 [0, days) の使用量。区間は隙間なく昇順に並ぶ。 */
export type UsageProfile = {
  days: number;
  segments: readonly UsageSegment[];
};

/** 日ごとの使用量（GB/日）から、同じ値が続く日をまとめた使用量を作る。 */
export const profileOfDaily = (daily: readonly number[]): UsageProfile => {
  const segments: UsageSegment[] = [];
  daily.forEach((value, day) => {
    const rate = Number.isFinite(value) && value > 0 ? value : 0;
    const last = segments[segments.length - 1];
    if (last && last.rate === rate) last.to = day + 1;
    else segments.push({ from: day, to: day + 1, rate });
  });
  return { days: daily.length, segments };
};

/** 一定ペースの使用量。 */
export const evenProfile = (dailyGb: number, days: number): UsageProfile => ({
  days,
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
  segment: number;
  lots: Lot[];
  result: SimResult;
};

export const initialSimState = (): SimState => ({
  t: 0,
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
  segment: state.segment,
  lots: state.lots.map((lot) => ({ ...lot })),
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
  const scheduled = policy.scheduled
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
    if (Number.isFinite(capacityGb)) result.boughtGb += capacityGb * count;
    if (role === "fill") {
      result.fillBuys += count;
      result.fillCost += price * count;
    }
    if (record) {
      result.purchases.push({
        at: purchase.at,
        toppingId: purchase.toppingId,
        price,
        role,
        count,
        interval: purchase.interval,
      });
    }
  };

  let lots = state.lots;
  let t = state.t;
  let next = 0;
  let segment = state.segment;

  while (t < end - TIME_EPSILON) {
    // その日の始めに予定された購入。
    while (next < scheduled.length) {
      const purchase = scheduled[next] as ScheduledPurchase;
      if (purchase.day > t + TIME_EPSILON) break;
      next += 1;
      const count = purchase.count ?? 1;
      if (count <= 0) continue;
      lots.push({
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

    // 期限を迎えたバケットを失効させる。
    if (lots.some((lot) => lot.expiry <= t + TIME_EPSILON)) {
      const kept: Lot[] = [];
      for (const lot of lots) {
        if (lot.expiry <= t + TIME_EPSILON) {
          if (!lot.unlimited) result.wasteGb += lot.remaining;
        } else {
          kept.push(lot);
        }
      }
      lots = kept;
    }

    while (
      segment < segments.length - 1 &&
      (segments[segment] as UsageSegment).to <= t + TIME_EPSILON
    ) {
      segment += 1;
    }
    const current = segments[segment];
    const inSegment = current !== undefined && current.to > t + TIME_EPSILON;
    const rate = inSegment ? current.rate : 0;

    // バケットの状態が変わらない限り、この時刻まで同じ速さで使い続ける。
    let stop = end;
    if (inSegment) stop = Math.min(stop, current.to);
    const nextScheduled = scheduled[next];
    if (nextScheduled) stop = Math.min(stop, nextScheduled.day);

    let boundary = stop;
    let unlimitedActive = false;
    let active: Lot | null = null;
    for (const lot of lots) {
      if (lot.expiry < boundary) boundary = lot.expiry;
      if (lot.unlimited) {
        unlimitedActive = true;
      } else if (
        lot.remaining > CAPACITY_EPSILON_GB &&
        (!active || lot.expiry < active.expiry)
      ) {
        active = lot;
      }
    }

    if (unlimitedActive || rate <= 0) {
      t = boundary;
      continue;
    }

    if (!active) {
      // 残量がすべて尽きた。補充トッピングを買う。
      lots = [];
      if (!fill) {
        result.shortageGb += rate * (stop - t);
        t = stop;
        continue;
      }
      const validity = fill.period.days;
      const unlimitedFill = !Number.isFinite(fill.capacityGb);
      const lifetime = unlimitedFill
        ? validity
        : Math.min(fill.capacityGb / rate, validity);
      // 次の予定・使用量の変わり目までに、尽きるか期限切れになる本数はまとめて数える。
      const cycles = Math.floor((stop - t) / lifetime + TIME_EPSILON);
      if (cycles >= 1) {
        account({
          at: t,
          toppingId: fill.id,
          price: fill.price,
          capacityGb: fill.capacityGb,
          role: "fill",
          count: cycles,
          interval: lifetime,
        });
        if (!unlimitedFill) {
          result.wasteGb +=
            cycles * Math.max(0, fill.capacityGb - rate * lifetime);
        }
        t = Math.min(t + cycles * lifetime, stop);
        continue;
      }
      lots.push({
        remaining: fill.capacityGb,
        expiry: t + validity,
        unlimited: unlimitedFill,
        price: fill.price,
        capacityGb: fill.capacityGb,
        validity,
      });
      account({
        at: t,
        toppingId: fill.id,
        price: fill.price,
        capacityGb: fill.capacityGb,
        role: "fill",
        count: 1,
        interval: 0,
      });
      continue;
    }

    const depletion = t + active.remaining / rate;
    if (depletion <= boundary) {
      active.remaining = 0;
      lots = lots.filter((lot) => lot !== active);
      t = depletion;
      continue;
    }
    // 尽きる時刻が境界よりわずかに後でも、残量は容量の誤差で判定する（時刻の誤差で捨てない）。
    const left = active.remaining - rate * (boundary - t);
    if (left <= CAPACITY_EPSILON_GB) {
      active.remaining = 0;
      lots = lots.filter((lot) => lot !== active);
    } else {
      active.remaining = left;
    }
    t = boundary;
  }

  state.lots = lots;
  state.t = Math.max(t, end);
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
    if (lot.expiry <= profile.days + TIME_EPSILON) {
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
