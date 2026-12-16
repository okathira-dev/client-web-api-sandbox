/** イベントを入れた1年の判定文を組み立てる。 */

import type { EventAnalysis } from "../../domain/eventAnalysis";
import type { ComboMethod, DedicatedMethod } from "../../domain/spikeCombo";
import type { LiteralEvaluation } from "../../domain/strategies";
import { addDaysIso, shortDateOf } from "../../utils/date";
import { formatF1, formatYen } from "../../utils/format";

export const dayLabelOf = (horizonStart: string, index: number) =>
  shortDateOf(addDaysIso(horizonStart, index));

export const rangeLabelOf = (horizonStart: string, from: number, to: number) =>
  dayLabelOf(horizonStart, from) +
  (to > from ? `〜${dayLabelOf(horizonStart, to)}` : "");

/** 買う日の一覧。同じ日に複数回なら「×回数」を付ける。多いときは先頭だけ。 */
const purchaseDaysLabel = (method: DedicatedMethod, horizonStart: string) => {
  const shown = method.purchases.slice(0, 6).map(({ day, count }) => {
    const label = dayLabelOf(horizonStart, day);
    return count > 1 ? `${label}×${count}` : label;
  });
  const rest = method.purchases.length - shown.length;
  return rest > 0 ? `${shown.join("・")} ほか${rest}日` : shown.join("・");
};

/** イベントの期間ごとの買い方を1文にする。 */
export const describeMethod = (method: ComboMethod, horizonStart: string) => {
  const range = rangeLabelOf(horizonStart, method.from, method.to);
  const extra = `普段より ${formatF1(method.excessGb)} GB 多い`;
  if (method.kind === "absorb") {
    return `${range}（${extra}）：別には買わず、この買い方のまま使う`;
  }
  if (method.kind === "covered") {
    return `${range}（${extra}）：前のイベントで買った使い放題の有効期間内`;
  }
  const days = purchaseDaysLabel(method, horizonStart);
  const partial = method.partial ? "。残りはこの買い方のまま使う" : "";
  if (method.kind === "unlimited") {
    return `${range}（${extra}）：${method.topping.name} を ${method.count}回（${days}）、${formatYen(method.topping.price)}円 × ${method.count} = ${formatYen(method.cost)}円${partial}`;
  }
  return `${range}（${extra}）：${method.topping.name} を別に ${method.count}回（${days}）、${formatYen(method.cost)}円${partial}`;
};

export type Verdict = {
  /** 結論の1〜2文。 */
  headline: string;
  /** 箇条書きにする内訳・比較・注意。 */
  points: string[];
};

/** 1年の終わりに残る分を差し引いた額（続けて使うときの目安）。 */
const netOf = (cost: number, carryOverValue: number) => cost - carryOverValue;

/**
 * 実際の買い方として同じか。買い足しが一度も起きなければ、買い足し用のトッピングが違っても
 * 買うものは同じなので、金額・回数・量で比べる。
 */
const samePurchases = (a: LiteralEvaluation, b: LiteralEvaluation) =>
  a.key === b.key ||
  (Math.round(a.annualCost) === Math.round(b.annualCost) &&
    a.buysPerYear === b.buysPerYear &&
    Math.abs(a.boughtGbPerYear - b.boughtGbPerYear) < 0.005);

/** イベントによる支払額の変化を1文にする。 */
const changeSentence = (before: number, after: number) => {
  const diff = Math.round(after) - Math.round(before);
  if (diff === 0) {
    return `イベントがあっても、この1年の支払額は変わりません（${formatYen(after)}円）。`;
  }
  return `イベントで、この1年の支払額が ${formatYen(Math.abs(diff))}円${diff > 0 ? "増えます" : "減ります"}（${formatYen(before)}円 → ${formatYen(after)}円）。`;
};

/**
 * 判定文。比較の相手は「イベントがないときの、この1年の最安」をイベント込みで回した額。
 * イベントがなければ null。
 */
export const verdictOf = (
  analysis: EventAnalysis,
  eventNames: string,
  horizonStart: string,
): Verdict | null => {
  const { best, plainBest, plainBestWithEvents, normalWinnerBaseline } =
    analysis;
  if (!best) return null;
  const points: string[] = [];
  const statusLabel =
    analysis.comboStatus === "pending"
      ? "（計算中）"
      : analysis.comboStatus === "failed"
        ? "（別に買う案を除く）"
        : "";
  let headline: string;

  // イベントがないときの最安のまま使った場合との比較。
  const comparePlain = (bestCost: number, bestCarry: number) => {
    if (!plainBest || !plainBestWithEvents) return;
    const diff =
      Math.round(plainBestWithEvents.annualCost) - Math.round(bestCost);
    points.push(
      diff > 0
        ? `イベントがないときの最安「${plainBest.label}」のまま使うと ${formatYen(plainBestWithEvents.annualCost)}円で、${formatYen(diff)}円高くなります。`
        : `イベントがないときの最安「${plainBest.label}」のまま使っても同じ ${formatYen(plainBestWithEvents.annualCost)}円です（買う回数が少ない方、次に買う量が多い方を上にしています）。`,
    );
    const plainNet = netOf(
      plainBestWithEvents.annualCost,
      plainBestWithEvents.sim.carryOverValue,
    );
    if (
      diff > 0 &&
      plainBestWithEvents.sim.carryOverValue >= 1 &&
      Math.round(plainNet) <= Math.round(netOf(bestCost, bestCarry))
    ) {
      points.push(
        `ただし「${plainBest.label}」は、1年の終わりに約 ${formatYen(plainBestWithEvents.sim.carryOverValue)}円分（有効期間が残っている容量）を翌年に持ち越します。その分を差し引いた目安では「${plainBest.label}」のほうが安いか同じなので、翌年も続けて使うなら、乗り換えなくても損はしない見込みです。`,
      );
    }
  };

  if (best.kind === "combo") {
    const c = best.combo;
    headline = `${statusLabel}イベント（${eventNames}）の日だけ別にトッピングを買い、ふだんは「${c.base.label}」を続けるのが、この1年の最安です。支払額は ${formatYen(c.cost)}円（ふだんの分 ${formatYen(c.cost - c.dedicatedCost)}円 ＋ イベント分 ${formatYen(c.dedicatedCost)}円）。`;
    for (const method of c.methods) {
      points.push(describeMethod(method, horizonStart));
    }
    comparePlain(c.cost, c.carryOverValue);
  } else if (
    plainBest &&
    plainBestWithEvents &&
    samePurchases(best.evaluation, plainBestWithEvents)
  ) {
    headline = `${statusLabel}イベント（${eventNames}）があっても、この1年の最安は「${plainBest.label}」のままです。`;
    points.push(
      changeSentence(plainBest.annualCost, best.evaluation.annualCost),
    );
    const fill = best.evaluation.fill;
    if (
      best.evaluation.kind !== "repeat" &&
      best.evaluation.fillUsed &&
      fill &&
      !plainBest.fillUsed
    ) {
      points.push(`容量が足りなくなる分は ${fill.name} で買い足します。`);
    }
  } else {
    const e: LiteralEvaluation = best.evaluation;
    headline = `${statusLabel}イベント（${eventNames}）を入れると、この1年の最安は「${e.label}」に変わります。支払額は ${formatYen(e.annualCost)}円です。`;
    comparePlain(e.annualCost, e.sim.carryOverValue);
  }

  // イベントがなくても、1年で区切ると長く続けたときの最安と違う買い方が安くなる場合の説明。
  if (
    plainBest &&
    normalWinnerBaseline &&
    !samePurchases(plainBest, normalWinnerBaseline) &&
    Math.round(plainBest.annualCost) <
      Math.round(normalWinnerBaseline.annualCost)
  ) {
    const carry = normalWinnerBaseline.sim.carryOverValue;
    points.push(
      `イベントがなくても、この1年だけなら「${plainBest.label}」（${formatYen(plainBest.annualCost)}円）のほうが、結論の「${normalWinnerBaseline.label}」（${formatYen(normalWinnerBaseline.annualCost)}円）より安くなります。${carry >= 1 ? `結論の買い方は約 ${formatYen(carry)}円分を翌年に持ち越すためで、` : "1年で区切ると買う時期によって差が出るためで、"}長く続けるなら結論の買い方が安くなります。`,
    );
  }

  if (analysis.comboStatus === "pending") {
    points.push(
      "イベント分を別に買う組み合わせを計算しています。終わると、最安や順位が変わることがあります。",
    );
  } else if (analysis.comboStatus === "failed") {
    points.push(
      "イベント分を別に買う組み合わせを計算できませんでした。その案を含めると、もっと安くなることがあります。",
    );
  }
  return { headline, points };
};
