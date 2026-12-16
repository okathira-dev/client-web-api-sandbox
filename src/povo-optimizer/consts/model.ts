/**
 * 計算モデルの約束事。
 *
 * 換算はpovoの有効期間の数え方に合わせ、月＝30日、年＝365日とする。
 * 暦月に従うのはサブスク型トッピングの自動購入だけで、それは domain/calendar.ts が扱う。
 */

export const DAYS_PER_MONTH = 30;
export const DAYS_PER_YEAR = 365;
export const MONTHS_PER_YEAR = DAYS_PER_YEAR / DAYS_PER_MONTH;

/** 集計期間（イベントを反映する1年間）の日数。 */
export const HORIZON_DAYS = DAYS_PER_YEAR;

/** サブスクは暦月で年12回更新される。 */
export const SUBSCRIPTION_DELIVERIES_PER_YEAR = 12;

/**
 * サブスクの定常値は、閏年を含む4年間（48回の更新）を連続時間のシミュレーションで回し、365日あたりに直す。
 * 月の長さ（28〜31日）の違いを平均するため。
 */
export const SUBSCRIPTION_STEADY_YEARS = 4;

/**
 * 追加トッピングの入力範囲。
 * 有効日数の上限を365日にするのは、年1回のベースより後まで残る補充を閉形式で扱わないため。
 */
export const MIN_VALIDITY_DAYS = 1;
export const MAX_VALIDITY_DAYS = 365;
export const CUSTOM_CAPACITY_MIN_GB = 0.01;
export const CUSTOM_CAPACITY_MAX_GB = 100_000;
export const CUSTOM_CAPACITY_STEP_GB = 0.01;
export const CUSTOM_PRICE_MIN_JPY = 1;
export const CUSTOM_PRICE_MAX_JPY = 10_000_000;

/** 残量の比較に使う誤差。 */
export const CAPACITY_EPSILON_GB = 1e-9;

export const DEFAULT_AVG_MONTHLY_GB = 2.78;
export const AVG_MONTHLY_MIN_GB = 0.01;
export const AVG_MONTHLY_MAX_GB = 200;
export const AVG_SLIDER_MAX_GB = 60;

/**
 * 月平均ごとの最適の一覧（標準トッピングだけ・プライム不要）の範囲。刻みは入力と同じ 0.01GB。
 * これより上は、生成時に入力の上限まで最後の買い方の系統が変わらないことを確かめる。
 */
export const WINNER_TABLE_STEP_GB = 0.01;
export const WINNER_TABLE_MAX_GB = 50;

/** 突発利用イベントの日数の範囲と、クイック追加の日数。 */
export const EVENT_MIN_DAYS = 1;
export const EVENT_MAX_DAYS = 365;
export const EVENT_QUICK_ADD_DAYS = [1, 3, 7, 30] as const;
/** イベント1件の期間合計の上限（GB）。 */
export const EVENT_MAX_TOTAL_GB = 100_000;

/** 結果の表示件数。 */
export const RANKING_LIMIT = 8;
export const EVENT_RANKING_LIMIT = 6;
/**
 * 併用案の探索で、同じ状態に着いた経路をまとめるために覚える状態の数の上限（元の買い方ごと）。
 * 超えた分は覚えないだけで調べるので、結果は変わらない。メモリーを抑えるための値。
 */
export const REACHED_STATE_LIMIT = 1_000_000;
/** 探索の前に、元にする買い方ごとに貪欲に1通りだけたどるときの回数の上限。 */
export const COMBO_DIVE_NODE_BUDGET = 2_000;
/**
 * 全探索の前に、元にする買い方ごとの回数をこの上限で限って下見する（上限1つにつき1回り）。
 * 途中でやめた元の買い方は、最後に回数を限らずに初めから調べ直すので、結果の順位は変わらない。
 */
export const COMBO_PREVIEW_VISIT_LIMITS: readonly number[] = [3_000];
/** 探索の前に、見つけた案を1期間ずつ入れ替えて改善する回数。 */
export const COMBO_IMPROVE_PASSES = 3;
/**
 * 期間ごとの候補の数。使い放題は普段より多い分が大きい日から k 日に置き、k はこの日数まで1日ずつ、
 * それより先は間引いて最後に全日。専用のトッピングは先頭から k 本で、k はこの本数まで1本ずつ、
 * それより先は約1.5倍ずつ増やして最後に全本数。
 */
export const COMBO_UNLIMITED_DENSE_DAYS = 62;
export const COMBO_DEDICATED_DENSE_COUNT = 4;

/** グラフの横軸の上限（月平均）と、単独繰り返しの線を描くカタログのトッピング。 */
export const CHART_MAX_AVG_GB = 40;
export const CHART_SERIES_IDS: readonly string[] = [
  "1g180",
  "3g30",
  "5g30",
  "30g30",
  "60g365",
  "120g365",
  "360g365",
];

/** グラフの線を描く点の刻み。最安の線は、これに加えて最安が変わる点でも描く。 */
export const CHART_STEP_GB = 0.05;
