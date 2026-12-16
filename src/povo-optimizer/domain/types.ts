import type { Exact } from "./exact";

/**
 * トッピングの期間の数え方は2通りある。
 *
 * - days: 購入時から指定日数（povoは購入完了から24時間ごとに1日と数える）。
 *   購入日は使い方に応じてずれていく。
 * - monthly: サブスク型。暦月で自動購入され、データは次回自動購入日の前日まで使える。
 */
export type Period = { kind: "days"; days: number } | { kind: "monthly" };

export type Topping = {
  id: string;
  name: string;
  /** GB。Infinity は使い放題（容量無限）。 */
  capacityGb: number;
  period: Period;
  /** 税込の円。monthly は1回（1か月）あたり。 */
  price: number;
  origin: "catalog" | "custom";
};

export type RollingTopping = Topping & {
  period: { kind: "days"; days: number };
};
export type MonthlyTopping = Topping & { period: { kind: "monthly" } };

export type PrimeBundle = {
  id: string;
  /** 同梱されるデータトッピング（有効期間365日）の id。 */
  baseId: string;
  name: string;
  /** 終了時期未定のキャンペーン価格。 */
  campaignPrice: number;
  /** 通常価格（データ料金＋プライム単独の年会費と同額）。 */
  regularPrice: number;
};

export type BundlePricing = "campaign" | "regular";

export type PrimeSettings = {
  required: boolean;
  bundlePricing: BundlePricing;
};

/** 計算に使う条件一式。 */
export type PlanContext = {
  /** カタログと追加トッピングを合わせた一覧（並び順はタイブレークに使う）。 */
  toppings: readonly Topping[];
  bundles: readonly PrimeBundle[];
  prime: PrimeSettings;
  /** 集計期間の開始日（YYYY-MM-DD）。サブスクの更新日の起点にもなる。 */
  horizonStart: string;
};

export type StrategyKind =
  | "repeat"
  | "annualBase"
  | "primeBundle"
  | "subscription";

export type PrimeCoverage = "none" | "standalone" | "bundle";

/** 1つの買い方の評価結果。定常値なら1年あたり、365日実額なら集計期間の合計。 */
export type Evaluation = {
  /** 買い方を一意に表す。不足分のトッピングも含む。 */
  key: string;
  /** 不足分のトッピングを除いた買い方の系統。 */
  groupKey: string;
  /**
   * 系統と「補充が起きるか」だけで区別した買い方。補充トッピングの種類の違いは含めない。
   * 最適が切り替わる目安とレンジ表はこの単位で見る。
   */
  familyKey: string;
  kind: StrategyKind;
  label: string;
  /** familyKey に対応する表記（補充トッピング名を含まない）。 */
  familyLabel: string;
  /** 定期的に買うベース（年1回・毎月）。単独繰り返しでは null。 */
  base: Topping | null;
  /**
   * 残量が尽きるたびに買うトッピング。単独繰り返しではそのトッピング自身。
   * ベースのある買い方で補充が一度も起きないときは null（補充の種類は決まっていない）。
   */
  fill: RollingTopping | null;
  /** 補充が一度も発生しないなら false。 */
  fillUsed: boolean;
  prime: PrimeCoverage;
  /** annualCost に含まれるプライム単独の年会費。 */
  primeCost: number;
  annualCost: number;
  buysPerYear: number;
  fillBuysPerYear: number;
  /** 使い放題を除いた購入量（GB）。 */
  boughtGbPerYear: number;
  /** 使い放題を除いた失効量（GB）。 */
  wasteGbPerYear: number;
  /** 使用が増えたときに追加で買うトッピングの単価。補充が起きていない買い方では null。 */
  unitPrice: number | null;
  /** 生成順。最後のタイブレークに使う。 */
  order: number;
  /**
   * 定常値の順位を厳密に比べるための年間の購入回数と購入量（1/3000 GB 単位、使い放題を除く）。
   * 365日の実額は持たない。
   */
  exactRank?: { buys: Exact; boughtUnits: Exact };
};
