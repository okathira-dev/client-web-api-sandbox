/** グラフの系列色。ライト・ダークどちらの背景でも読める中間の明度にしている。 */
const SERIES_COLORS: Record<string, string> = {
  "1g180": "#8a9a92",
  "3g30": "#1f9e86",
  "5g30": "#2f7fbf",
  "30g30": "#c8453c",
  "60g365": "#d99a06",
  "120g365": "#8e62b8",
  "360g365": "#6b7a73",
};

/** 追加トッピングの系列に順に割り当てる色。 */
const CUSTOM_COLORS = ["#d4569a", "#4d9c2f", "#b06d2c", "#3a8fa8"];

export const colorOfSeries = (id: string, index: number): string =>
  SERIES_COLORS[id] ?? CUSTOM_COLORS[index % CUSTOM_COLORS.length] ?? "#888888";
