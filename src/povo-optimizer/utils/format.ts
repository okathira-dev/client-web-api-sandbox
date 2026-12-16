const yenFormat = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat("ja-JP", {
  maximumFractionDigits: 2,
});

/** 円単位に丸めて桁区切り（-0 は 0 にする）。 */
export const formatYen = (value: number): string =>
  yenFormat.format(Math.round(value) || 0);

/** 小数1桁まで。 */
export const formatF1 = (value: number): string =>
  oneDecimal.format(Math.round(value * 10) / 10);

/** 小数2桁まで。 */
export const formatF2 = (value: number): string =>
  twoDecimals.format(Math.round(value * 100) / 100);

const fixedTwoDecimals = new Intl.NumberFormat("ja-JP", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** 0.01GB刻みの値。小数があれば2桁にそろえる（0.8 → 0.80、200 → 200）。 */
export const formatStepGb = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded)
    ? twoDecimals.format(rounded)
    : fixedTwoDecimals.format(rounded);
};

/** 符号つきの差（+1,234 / −1,234）。表示上ゼロになる差は ±0 とする。 */
export const formatSigned = (
  value: number,
  format: (n: number) => string,
): string => {
  const body = format(Math.abs(value));
  if (body === format(0)) return `±${body}`;
  return `${value > 0 ? "+" : "−"}${body}`;
};

/** 入力欄に戻す数値の文字列（桁区切りなし）。 */
export const roundForInput = (value: number, digits: number): string =>
  String(Math.round(value * 10 ** digits) / 10 ** digits);
