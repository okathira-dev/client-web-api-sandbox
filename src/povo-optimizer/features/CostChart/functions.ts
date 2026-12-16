export type LabelPlacement = {
  /** 文字の左端の x。 */
  start: number;
  /** 段（0 が軸にいちばん近い）。 */
  row: number;
};

/**
 * 横軸の値の文字を、重ならないように段に分けて置く。xs は小さい順。
 * それぞれ中心を x に合わせ、描画領域 [left, right] からはみ出す分は内側に寄せる。
 * 左から順に、前の文字と gap 以上離れる最も軸に近い段に置く。
 */
export const placeAxisLabels = (
  xs: readonly number[],
  widths: readonly number[],
  left: number,
  right: number,
  gap: number,
): LabelPlacement[] => {
  const rowEnds: number[] = [];
  return xs.map((x, i) => {
    const width = widths[i] ?? 0;
    const start = Math.min(Math.max(x - width / 2, left), right - width);
    let row = rowEnds.findIndex((end) => end + gap <= start);
    if (row < 0) row = rowEnds.length;
    rowEnds[row] = start + width;
    return { start, row };
  });
};
