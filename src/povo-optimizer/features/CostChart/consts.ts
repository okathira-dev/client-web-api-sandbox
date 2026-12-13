/**
 * グラフの系列色。白（ライト）と #121212（ダーク）のどちらの背景に対しても
 * コントラスト比 3:1 以上になる中間の明度にしている。
 */
const SERIES_COLORS: Record<string, string> = {
  "1g180": "#7a8580",
  "3g30": "#14907a",
  "5g30": "#2f7fbf",
  "30g30": "#d0483e",
  "60g365": "#b07c00",
  "120g365": "#9467c4",
  "360g365": "#6b7a73",
};

/** 追加トッピングの系列に順に割り当てる色。 */
const CUSTOM_COLORS = ["#c94b8f", "#4a8f2b", "#a8682a", "#2f86a0"];

/** 色だけに頼らず線を見分けられるよう、系列ごとに線の模様を変える。 */
const SERIES_DASHES: Record<string, string> = {
  "1g180": "2 3",
  "3g30": "",
  "5g30": "9 4",
  "30g30": "12 3 2 3",
  "60g365": "5 3",
  "120g365": "1 3 7 3",
  "360g365": "14 5",
};

const CUSTOM_DASHES = ["6 2 2 2", "3 6", "10 2", "2 2 8 2"];

export const colorOfSeries = (id: string, index: number): string =>
  SERIES_COLORS[id] ?? CUSTOM_COLORS[index % CUSTOM_COLORS.length] ?? "#7a8580";

export const dashOfSeries = (id: string, index: number): string =>
  SERIES_DASHES[id] ?? CUSTOM_DASHES[index % CUSTOM_DASHES.length] ?? "";
