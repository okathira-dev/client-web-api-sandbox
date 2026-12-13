/**
 * povo2.0 の常設データトッピング（税込）。料金データの正本はこのファイルだけに置く。
 *
 * 期間限定・コラボ・コンテンツ付きのトッピングは常に買えるとは限らないため含めない。
 * 必要なら画面の「トッピングを追加」から同じ形で足す。
 */

import type { PrimeBundle, Topping } from "../domain/types";

/** 公式トッピングシミュレーターの表記上の価格時点。 */
export const PRICE_AS_OF = "2026-12-10";
/** 公式ページを確認した日。 */
export const CATALOG_CHECKED_ON = "2026-12-13";

export const PRIME_STANDALONE_ANNUAL_JPY = 5900;

const days = (n: number) => ({ kind: "days", days: n }) as const;
const monthly = { kind: "monthly" } as const;

export const CATALOG_TOPPINGS: readonly Topping[] = [
  {
    id: "1g7",
    name: "1GB（7日間）",
    capacityGb: 1,
    period: days(7),
    price: 390,
    origin: "catalog",
  },
  {
    id: "1g180",
    name: "1GB（180日間）",
    capacityGb: 1,
    period: days(180),
    price: 1260,
    origin: "catalog",
  },
  {
    id: "3g30",
    name: "3GB（30日間）",
    capacityGb: 3,
    period: days(30),
    price: 990,
    origin: "catalog",
  },
  {
    id: "5g30",
    name: "5GB（30日間）",
    capacityGb: 5,
    period: days(30),
    price: 1380,
    origin: "catalog",
  },
  {
    id: "30g30",
    name: "30GB（30日間）",
    capacityGb: 30,
    period: days(30),
    price: 2780,
    origin: "catalog",
  },
  {
    id: "90g90",
    name: "90GB（90日間）",
    capacityGb: 90,
    period: days(90),
    price: 7980,
    origin: "catalog",
  },
  {
    id: "180g180",
    name: "180GB（180日間）",
    capacityGb: 180,
    period: days(180),
    price: 14880,
    origin: "catalog",
  },
  {
    id: "60g365",
    name: "60GB（365日間）",
    capacityGb: 60,
    period: days(365),
    price: 13200,
    origin: "catalog",
  },
  {
    id: "120g365",
    name: "120GB（365日間）",
    capacityGb: 120,
    period: days(365),
    price: 21600,
    origin: "catalog",
  },
  {
    id: "360g365",
    name: "360GB（365日間）",
    capacityGb: 360,
    period: days(365),
    price: 26400,
    origin: "catalog",
  },
  {
    id: "1320g365",
    name: "1.32TB（365日間）",
    capacityGb: 1320,
    period: days(365),
    price: 39240,
    origin: "catalog",
  },
  {
    id: "unl24",
    name: "データ使い放題（24時間）",
    capacityGb: Number.POSITIVE_INFINITY,
    period: days(1),
    price: 330,
    origin: "catalog",
  },
  {
    id: "sub05",
    name: "0.5GB（毎月）",
    capacityGb: 0.5,
    period: monthly,
    price: 600,
    origin: "catalog",
  },
  {
    id: "sub5",
    name: "5GB（毎月）",
    capacityGb: 5,
    period: monthly,
    price: 1380,
    origin: "catalog",
  },
  {
    id: "sub30",
    name: "30GB（毎月）",
    capacityGb: 30,
    period: monthly,
    price: 2780,
    origin: "catalog",
  },
];

/**
 * Amazonプライム（1年間）付きの年間トッピング。
 * キャンペーン価格はデータ料金＋3,500円、通常価格はデータ料金＋5,900円。
 * プライムを含むトッピングは購入日から365日経過するまで再購入できない。
 */
export const PRIME_BUNDLES: readonly PrimeBundle[] = [
  {
    id: "60g365p",
    baseId: "60g365",
    name: "60GB（365日間）＋プライム",
    campaignPrice: 16700,
    regularPrice: 19100,
  },
  {
    id: "120g365p",
    baseId: "120g365",
    name: "120GB（365日間）＋プライム",
    campaignPrice: 25100,
    regularPrice: 27500,
  },
  {
    id: "360g365p",
    baseId: "360g365",
    name: "360GB（365日間）＋プライム",
    campaignPrice: 29900,
    regularPrice: 32300,
  },
  {
    id: "1320g365p",
    baseId: "1320g365",
    name: "1.32TB（365日間）＋プライム",
    campaignPrice: 42740,
    regularPrice: 45140,
  },
];

/** 対象外にしたトッピング（画面の注記用）。 */
export const EXCLUDED_TOPPING_NOTES: readonly string[] = [
  "150GB（180日間）12,980円は2026年7月31日で提供終了",
  "60GB（90日間）・300GB（90日間）は現行の一覧に掲載なし",
  "使い放題の1時間・2時間・6時間は日単位のモデルで表せないため対象外",
  "期間限定・コラボ・まとめ買い（回数券型）のトッピングは既定では対象外（01の「トッピングを追加する」で足せます）",
];

/** 期間限定トッピングを追加するときの例。 */
export const LIMITED_TOPPING_PRESETS: readonly {
  label: string;
  topping: Omit<Topping, "id" | "origin">;
}[] = [
  {
    label: "12GB（365日間）6,240円 — 2026年12月の期間限定",
    topping: {
      name: "12GB（365日間・期間限定）",
      capacityGb: 12,
      period: days(365),
      price: 6240,
    },
  },
];

export type SourceLink = { label: string; url: string; asOf: string };

export const SOURCES: readonly SourceLink[] = [
  {
    label: "povo公式 トッピングシミュレーター",
    url: "https://povo.jp/topping-simulator/",
    asOf: "2026年12月10日時点の表記",
  },
  {
    label: "データ追加30GB（毎月）：自動購入日と有効期限",
    url: "https://povo.jp/topping-list/detail/30G_subscription/",
    asOf: "2026年7月1日現在",
  },
  {
    label: "サブスクトッピングの自動購入",
    url: "https://povo.jp/subscription_auto-charge_diff/",
    asOf: "日付記載なし",
  },
  {
    label: "データ追加60GB＋Amazonプライム（1年間）",
    url: "https://povo.jp/topping-list/detail/60G_365d_amazon/",
    asOf: "2026年9月7日現在",
  },
  {
    label: "データ追加120GB＋Amazonプライム（1年間）",
    url: "https://povo.jp/topping-list/detail/120G_365d_amazon/",
    asOf: "2026年12月1日現在",
  },
  {
    label: "データ使い放題（24時間）",
    url: "https://povo.jp/topping-list/detail/24/",
    asOf: "2026年9月8日現在",
  },
  {
    label: "FAQ：複数のデータトッピングを持っている場合の消費順",
    url: "https://faq.povo.jp/faq/show/766?site_domain=default",
    asOf: "2025年10月10日更新",
  },
  {
    label: "FAQ：有料トッピングを180日間購入しない場合",
    url: "https://faq.povo.jp/faq/show/904?site_domain=default",
    asOf: "2026年6月8日更新",
  },
];
