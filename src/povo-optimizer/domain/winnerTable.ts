/**
 * 標準トッピングだけ・プライム不要のときの、月平均ごとの最適な買い方の一覧（0.01GB 刻み）。
 *
 * 一覧はブラウザーでは作らない。scripts/generateWinnerTable.ts で作り、consts/winnerTable.ts に置く。
 * 定常値が開始日によって変わるのはサブスクの配信日の並びだけなので、並びの指紋ごとに一覧を引く。
 * よくある並び（開始日が1〜28日）の一覧を丸ごと持ち、29〜31日に始めた場合など一部が変わる並びは
 * 変わる範囲だけを差し替える。
 */

import {
  AVG_MONTHLY_MAX_GB,
  DAYS_PER_MONTH,
  DAYS_PER_YEAR,
  SUBSCRIPTION_DELIVERIES_PER_YEAR,
  SUBSCRIPTION_STEADY_YEARS,
  WINNER_TABLE_MAX_GB,
} from "../consts/model";
import { subscriptionDeliveryOffsets } from "./calendar";
import { familyKeyOfKey } from "./strategies";
import type { PrimeBundle, Topping } from "./types";

/** [始まりの点（0.01GB 単位）, keys の添字]。次の要素の始まりの前の点まで続く。 */
export type WinnerTableRun = readonly [number, number];

export type WinnerTableData = {
  /** 生成に使った条件（カタログ・モデルの定数）の指紋。 */
  inputs: string;
  /** 一覧が持つ最大の点（0.01GB 単位）。最小は 1（0.01GB）。 */
  maxHundredths: number;
  /** maxHundredths より上は、この点まで最後の買い方のまま（生成時に確かめた）。 */
  sameUpToHundredths: number;
  /** 買い方の key（Evaluation の key）。 */
  keys: readonly string[];
  /** よくある配信日の並びでの一覧。 */
  base: readonly WinnerTableRun[];
  /** base の from〜to の点だけを runs で差し替えた一覧。 */
  patches: readonly {
    from: number;
    to: number;
    runs: readonly WinnerTableRun[];
  }[];
  /** 配信日の並びの指紋 → 0 なら base、i+1 なら patches[i]。 */
  schedules: Readonly<Record<string, number>>;
};

/** 一覧の1区間。from〜to（0.01GB 単位、両端を含む）で同じ買い方が最適。 */
export type WinnerSegment = {
  from: number;
  to: number;
  key: string;
  familyKey: string;
};

export type WinnerTable = {
  segments: readonly WinnerSegment[];
  /** 最後の区間の買い方が、この月平均（GB）まで続く。 */
  sameUpToGb: number;
};

/** FNV-1a（32bit）を2つの初期値で回し、16桁の16進にする。照合用で、暗号の強さは要らない。 */
export const fingerprintOf = (text: string): string => {
  const round = (seed: number) => {
    let hash = seed;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  };
  return round(0x811c9dc5) + round(0x01000193);
};

/** 定常値の計算に使う、サブスクの配信日の並び（開始日からの日数）の指紋。 */
export const scheduleKeyOf = (startIso: string): string =>
  fingerprintOf(
    subscriptionDeliveryOffsets(
      startIso,
      SUBSCRIPTION_STEADY_YEARS * SUBSCRIPTION_DELIVERIES_PER_YEAR + 1,
    ).join(","),
  );

/**
 * 一覧を作った条件の指紋。カタログや換算の定数が変わったら一覧を作り直す必要がある
 * （計算の中身を変えたときは、テストの照合と npm run povo:table:check で気づく）。
 */
export const winnerTableInputsOf = (
  toppings: readonly Topping[],
  bundles: readonly PrimeBundle[],
): string =>
  fingerprintOf(
    JSON.stringify({
      toppings,
      bundles,
      DAYS_PER_MONTH,
      DAYS_PER_YEAR,
      SUBSCRIPTION_DELIVERIES_PER_YEAR,
      SUBSCRIPTION_STEADY_YEARS,
    }),
  );

/** 一覧が今のカタログ・換算の定数・範囲（一覧の上限と入力の上限）で作られているか。 */
export const winnerTableIsCurrent = (
  data: WinnerTableData,
  toppings: readonly Topping[],
  bundles: readonly PrimeBundle[],
): boolean =>
  data.inputs === winnerTableInputsOf(toppings, bundles) &&
  data.maxHundredths === Math.round(WINNER_TABLE_MAX_GB * 100) &&
  data.sameUpToHundredths === Math.round(AVG_MONTHLY_MAX_GB * 100);

/** runs を点ごとの keys の添字に広げる（into の添字が 0.01GB 単位の点）。 */
const pointsOf = (
  runs: readonly WinnerTableRun[],
  from: number,
  to: number,
  into: Int32Array,
) => {
  for (let i = 0; i < runs.length; i++) {
    const [start, keyIndex] = runs[i] as WinnerTableRun;
    const end =
      i + 1 < runs.length ? (runs[i + 1] as WinnerTableRun)[0] : to + 1;
    for (let h = Math.max(start, from); h < end && h <= to; h++) {
      into[h] = keyIndex;
    }
  }
};

/** 開始日に合う一覧。配信日の並びが一覧にない（生成した範囲の外の日付など）なら null。 */
export const winnerTableFor = (
  data: WinnerTableData,
  startIso: string,
): WinnerTable | null => {
  const pattern = data.schedules[scheduleKeyOf(startIso)];
  if (pattern === undefined) return null;
  const points = new Int32Array(data.maxHundredths + 1);
  pointsOf(data.base, 1, data.maxHundredths, points);
  const patch = pattern > 0 ? data.patches[pattern - 1] : undefined;
  if (patch) pointsOf(patch.runs, patch.from, patch.to, points);
  const segments: WinnerSegment[] = [];
  for (let h = 1; h <= data.maxHundredths; h++) {
    const key = data.keys[points[h] as number] as string;
    const last = segments[segments.length - 1];
    if (last && last.key === key) {
      last.to = h;
    } else {
      segments.push({ from: h, to: h, key, familyKey: familyKeyOfKey(key) });
    }
  }
  return {
    segments,
    sameUpToGb: data.sameUpToHundredths / 100,
  };
};

/** 点ごとの key の並び（添字 1 が 0.01GB）を、区間の列に縮める。 */
export const runsOf = (
  keyIndexes: readonly number[],
  from: number,
  to: number,
): WinnerTableRun[] => {
  const runs: WinnerTableRun[] = [];
  for (let h = from; h <= to; h++) {
    const keyIndex = keyIndexes[h] as number;
    if (runs[runs.length - 1]?.[1] !== keyIndex) runs.push([h, keyIndex]);
  }
  return runs;
};
