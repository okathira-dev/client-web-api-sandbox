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
 * サブスクの定常値は、閏年を含む4年間（48回の更新）を日次で回して1年あたりに直す。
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
export const AVG_MONTHLY_MIN_GB = 0.1;
export const AVG_MONTHLY_MAX_GB = 200;
export const AVG_SLIDER_MAX_GB = 60;

/** 最適が切り替わる月平均を探す刻み。見つけた区間は二分探索で詰める。 */
export const SWITCH_SCAN_STEP_GB = 0.05;
export const SWITCH_BISECT_ITERATIONS = 10;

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
 * 突発専用プランの併用案を探すときに、期間ごとにシミュレーションを進める回数の上限（1回の判定あたり）。
 * 通常はこの範囲で全組み合わせを調べ終わる。超えたときは、それまでに見つけた最安を使う。
 */
export const COMBO_SEARCH_NODE_BUDGET = 60_000;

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
