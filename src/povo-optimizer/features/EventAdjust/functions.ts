/** 突発利用の判定文を組み立てる。 */

import type { EventAnalysis } from "../../domain/eventAnalysis";
import type { ComboMethod, DedicatedMethod } from "../../domain/spikeCombo";
import { addDaysIso, shortDateOf } from "../../utils/date";
import { formatF1, formatSigned, formatYen } from "../../utils/format";

export const dayLabelOf = (horizonStart: string, index: number) =>
  shortDateOf(addDaysIso(horizonStart, index));

export const rangeLabelOf = (horizonStart: string, from: number, to: number) =>
  dayLabelOf(horizonStart, from) +
  (to > from ? `〜${dayLabelOf(horizonStart, to)}` : "");

/** 置いた日の一覧。同じ日に複数本なら「×本数」を付ける。多いときは先頭だけ。 */
const purchaseDaysLabel = (method: DedicatedMethod, horizonStart: string) => {
  const shown = method.purchases.slice(0, 6).map(({ day, count }) => {
    const label = dayLabelOf(horizonStart, day);
    return count > 1 ? `${label}×${count}` : label;
  });
  const rest = method.purchases.length - shown.length;
  return rest > 0 ? `${shown.join("・")} ほか${rest}日` : shown.join("・");
};

export const describeMethod = (method: ComboMethod, horizonStart: string) => {
  const range = rangeLabelOf(horizonStart, method.from, method.to);
  const excess = `跳ね分 ${formatF1(method.excessGb)} GB`;
  if (method.kind === "absorb") {
    return `${range} の${excess}は通常の買い方で吸収`;
  }
  if (method.kind === "covered") {
    return `${range} の${excess}は前の期間に置いた使い放題の有効期間内`;
  }
  const days = purchaseDaysLabel(method, horizonStart);
  if (method.kind === "unlimited") {
    return `${range} は ${method.topping.name} を ${method.count}本（${days}、${formatYen(method.topping.price)}円 × ${method.count} = ${formatYen(method.cost)}円、${excess}）`;
  }
  return `${range} の${excess}は ${method.topping.name} を専用に ${method.count}本（${days}）買って ${formatYen(method.cost)}円で賄う`;
};

/** 判定文。イベントがなければ null。 */
export const verdictOf = (
  analysis: EventAnalysis,
  eventNames: string,
  horizonStart: string,
): string | null => {
  const { best, combo, normalWinner, normalWinnerBaseline } = analysis;
  if (!best) return null;
  const methodsText = (methods: readonly ComboMethod[]) =>
    methods.map((m) => describeMethod(m, horizonStart)).join("／");
  // 通常時の最適は、通常ペースで回したときの表記で呼ぶ。
  const normalName = normalWinnerBaseline?.label ?? normalWinner?.label ?? "";
  const normalPart = normalWinner
    ? `通常時の最適「${normalName}」のまま跳ね分も賄うと ${formatYen(normalWinner.annualCost)}円`
    : "";
  // 通常時は補充が要らず、イベントで初めて補充が起きる場合は、補充に使うトッピングを添える。
  const fillNote =
    normalWinner?.kind !== "repeat" &&
    normalWinner?.fillUsed &&
    normalWinner.fill &&
    !normalWinnerBaseline?.fillUsed
      ? `（容量が足りなくなる分は ${normalWinner.fill.name} で補充）`
      : "";
  let text: string;
  if (best.kind === "combo") {
    const c = best.combo;
    text = `イベント（${eventNames}）を反映すると、跳ねた日だけ専用のバケットで逃がす併用案が最安です。「${c.base.label} ＋ 突発専用プラン」で ${formatYen(c.cost)}円（通常の買い方 ${formatYen(c.cost - c.dedicatedCost)}円 ＋ 専用 ${formatYen(c.dedicatedCost)}円）。内訳：${methodsText(c.methods)}。`;
    if (normalWinner) {
      text += `${normalPart}${fillNote}で、差は ${formatYen(normalWinner.annualCost - c.cost)}円です。`;
    }
  } else if (normalWinner && best.evaluation.key === normalWinner.key) {
    const baseline = normalWinnerBaseline?.annualCost ?? 0;
    text = `イベント（${eventNames}）を反映しても、最適は通常時と同じ「${normalName}」です${fillNote}。この買い方の1年の実額は、通常ペースで ${formatYen(baseline)}円 → イベント込みで ${formatYen(normalWinner.annualCost)}円（${formatSigned(normalWinner.annualCost - baseline, formatYen)}円）です。`;
  } else {
    text = `イベント（${eventNames}）を反映すると最適が変わります。この1年間での最安は「${best.evaluation.label}」で ${formatYen(best.evaluation.annualCost)}円です。`;
    if (normalWinner) {
      text += `${normalPart}${fillNote}で、差は ${formatYen(normalWinner.annualCost - best.evaluation.annualCost)}円です。`;
    }
  }
  if (combo && best.kind !== "combo") {
    const bestCost = best.evaluation.annualCost;
    text +=
      Math.round(combo.cost) === Math.round(bestCost)
        ? ` 突発専用プランの併用案も ${formatYen(combo.cost)}円で同額です（購入回数が少ない方、同じなら購入量が多い方を上位にしています）。内訳：${methodsText(combo.methods)}。`
        : ` 突発専用プランの併用案（${formatYen(combo.cost)}円）も計算しましたが、この跳ね方では通常の買い方で賄う方が安くなります。内訳：${methodsText(combo.methods)}。`;
  }
  if (analysis.comboSearchTruncated) {
    text +=
      " 跳ねる期間が非常に多いため、併用案は計算量の上限までの組み合わせから選んでいます（より安い組み合わせが残っている可能性があります）。";
  }
  return text;
};
