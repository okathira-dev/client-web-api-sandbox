import { placeAxisLabels } from "./functions";

describe("横軸の値の文字の置き方", () => {
  test("離れていれば同じ段に置く", () => {
    expect(placeAxisLabels([100, 200], [30, 30], 0, 400, 4)).toEqual([
      { start: 85, row: 0 },
      { start: 185, row: 0 },
    ]);
  });

  test("重なる文字は次の段に置き、空いた段には戻す", () => {
    expect(
      placeAxisLabels([100, 105, 110, 200], [30, 30, 30, 30], 0, 400, 4),
    ).toEqual([
      { start: 85, row: 0 },
      { start: 90, row: 1 },
      { start: 95, row: 2 },
      { start: 185, row: 0 },
    ]);
  });

  test("描画領域の端からはみ出す文字は内側に寄せる", () => {
    expect(placeAxisLabels([2, 398], [30, 30], 0, 400, 4)).toEqual([
      { start: 0, row: 0 },
      { start: 370, row: 0 },
    ]);
  });
});
