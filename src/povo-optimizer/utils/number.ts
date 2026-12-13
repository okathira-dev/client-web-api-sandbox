/**
 * 入力欄の文字列を数値にする。全角の数字・小数点・マイナス、桁区切りのカンマ、前後の空白を受け付ける。
 * 空欄や数値として読めないものは null。
 */
export const parseNumberText = (text: string): number | null => {
  const normalized = text
    .replace(/[０-９．－]/g, (c) =>
      String.fromCharCode(c.charCodeAt(0) - 0xfee0),
    )
    .replace(/[,，\s]/g, "")
    .replace(/[−ー]/g, "-");
  if (normalized === "" || !/^-?(\d+\.?\d*|\.\d+)$/.test(normalized)) {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
};

/** value が step（0.01 など）の整数倍か。浮動小数の誤差は許す。 */
export const isMultipleOf = (value: number, step: number): boolean => {
  const ratio = value / step;
  return Math.abs(ratio - Math.round(ratio)) < 1e-6;
};
