/**
 * 突発日だけ専用のバケットで逃がす併用案（自動判定）。
 *
 * イベントで通常ペースを上回る分（跳ね分）を、重なる・隣り合うイベントごとに1つの期間にまとめる。
 * 期間ごとに次を比べ、通常の買い方で吸収するより安いものだけを採用する（時系列順の貪欲法）。
 * - 使い放題：跳ねた日に使い放題のバケットを置く（有効期間内の跳ねは1本でまかなう）。
 * - 専用トッピング：跳ね分だけを日次で回したときに買う日に、そのトッピングを置く。
 * どちらも使用量は書き換えず、追加のバケットとして同じシミュレーションに入れて総額を比べる。
 */

import { CAPACITY_EPSILON_GB } from "../consts/model";
import type { BuiltDaily } from "./events";
import {
  type ScheduledPurchase,
  type SimResult,
  scheduledOf,
  simulateDaily,
} from "./simulate";
import { isRolling, isUnlimited, type LiteralEvaluation } from "./strategies";
import type { PlanContext, RollingTopping } from "./types";

export type SpikeGroup = {
  /** 集計期間の何日目から何日目まで（両端を含む）。 */
  from: number;
  to: number;
  /** 各日の跳ね分（GB）。 */
  excess: number[];
  daysWithExcess: number;
  totalExcessGb: number;
};

export const spikeGroupsOf = (built: BuiltDaily): SpikeGroup[] => {
  const intervals: [number, number][] = [];
  for (const { coverage } of built.applied) {
    if (coverage.fromIndex === null || coverage.toIndex === null) continue;
    intervals.push([coverage.fromIndex, coverage.toIndex]);
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of intervals) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  const groups: SpikeGroup[] = [];
  for (const [from, to] of merged) {
    const excess: number[] = [];
    let daysWithExcess = 0;
    let totalExcessGb = 0;
    for (let d = from; d <= to; d++) {
      const value = Math.max(0, (built.daily[d] ?? 0) - built.normalDailyGb);
      excess.push(value);
      if (value > CAPACITY_EPSILON_GB) {
        daysWithExcess += 1;
        totalExcessGb += value;
      }
    }
    if (daysWithExcess > 0) {
      groups.push({ from, to, excess, daysWithExcess, totalExcessGb });
    }
  }
  return groups;
};

export type ComboMethod =
  | { kind: "absorb"; from: number; to: number; excessGb: number }
  | {
      kind: "unlimited" | "bucket";
      from: number;
      to: number;
      excessGb: number;
      topping: RollingTopping;
      purchaseDays: number[];
      cost: number;
    };

export type SpikeCombo = {
  base: LiteralEvaluation;
  /** 専用バケット込みの総額（プライム単独の年会費を含む）。 */
  cost: number;
  /** 専用に置いたバケットの代金。 */
  dedicatedCost: number;
  buys: number;
  wasteGb: number;
  methods: ComboMethod[];
};

/** 跳ねた日に使い放題を置く。前に置いた分の有効期間内なら新たに置かない。 */
const unlimitedInjections = (
  group: SpikeGroup,
  topping: RollingTopping,
): ScheduledPurchase[] => {
  const injections: ScheduledPurchase[] = [];
  let coveredUntil = Number.NEGATIVE_INFINITY;
  group.excess.forEach((value, i) => {
    const day = group.from + i;
    if (value <= CAPACITY_EPSILON_GB || day < coveredUntil) return;
    injections.push(scheduledOf(topping, day, day + topping.period.days));
    coveredUntil = day + topping.period.days;
  });
  return injections;
};

/** 跳ね分だけを日次で回し、そのトッピングを買う日に置く。 */
const dedicatedInjections = (
  group: SpikeGroup,
  topping: RollingTopping,
): ScheduledPurchase[] =>
  simulateDaily(group.excess, { scheduled: [], fill: topping }).purchases.map(
    (purchase) =>
      scheduledOf(
        topping,
        group.from + purchase.day,
        group.from + purchase.day + topping.period.days,
      ),
  );

const cheaper = (a: SimResult, b: SimResult): boolean => {
  const diff = Math.round(a.cost) - Math.round(b.cost);
  return diff < 0 || (diff === 0 && a.buys < b.buys);
};

export const spikeComboFor = (
  base: LiteralEvaluation,
  built: BuiltDaily,
  groups: readonly SpikeGroup[],
  ctx: PlanContext,
): SpikeCombo | null => {
  if (groups.length === 0) return null;
  const rolling = ctx.toppings.filter(isRolling);
  const simulateWith = (injections: readonly ScheduledPurchase[]) =>
    simulateDaily(built.daily, {
      scheduled: [...base.policy.scheduled, ...injections],
      fill: base.policy.fill,
    });

  let injections: ScheduledPurchase[] = [];
  let committed = simulateWith(injections);
  let dedicatedCost = 0;
  let usedDedicated = false;
  const methods: ComboMethod[] = [];

  for (const group of groups) {
    let choice: {
      topping: RollingTopping;
      injections: ScheduledPurchase[];
      sim: SimResult;
    } | null = null;
    for (const topping of rolling) {
      const candidate = isUnlimited(topping)
        ? unlimitedInjections(group, topping)
        : dedicatedInjections(group, topping);
      if (candidate.length === 0) continue;
      const sim = simulateWith([...injections, ...candidate]);
      if (!choice || cheaper(sim, choice.sim)) {
        choice = { topping, injections: candidate, sim };
      }
    }
    // 吸収より円単位で安いときだけ採用する。
    if (choice && Math.round(choice.sim.cost) < Math.round(committed.cost)) {
      usedDedicated = true;
      injections = [...injections, ...choice.injections];
      committed = choice.sim;
      const cost = choice.injections.reduce((sum, p) => sum + p.price, 0);
      dedicatedCost += cost;
      methods.push({
        kind: isUnlimited(choice.topping) ? "unlimited" : "bucket",
        from: group.from,
        to: group.to,
        excessGb: group.totalExcessGb,
        topping: choice.topping,
        purchaseDays: choice.injections.map((p) => p.day),
        cost,
      });
    } else {
      methods.push({
        kind: "absorb",
        from: group.from,
        to: group.to,
        excessGb: group.totalExcessGb,
      });
    }
  }
  if (!usedDedicated) return null;
  // 通常の買い方で一度も買わないなら、専用バケットだけを買う別の戦略と同じなので併用案にしない。
  if (base.policy.scheduled.length === 0 && committed.fillBuys === 0) {
    return null;
  }
  return {
    base,
    cost: committed.cost + base.primeCost,
    dedicatedCost,
    buys: committed.buys,
    wasteGb: committed.wasteGb,
    methods,
  };
};
