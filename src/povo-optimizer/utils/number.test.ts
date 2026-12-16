import { isMultipleOf, parseNumberText } from "./number";

describe("入力欄の数値", () => {
  test.each([
    ["12.5", 12.5],
    ["１２．５", 12.5],
    [" 1,000 ", 1000],
    ["－３", -3],
    ["−3", -3],
    [".5", 0.5],
    ["1.", 1],
  ] as const)("%s は %s として読む", (text, value) => {
    expect(parseNumberText(text)).toBe(value);
  });

  test.each(["", " ", "abc", "1e3", "1.2.3", "--1", "Infinity"])(
    "%s は数値として読まない",
    (text) => {
      expect(parseNumberText(text)).toBeNull();
    },
  );

  test("刻みの整数倍かを、浮動小数の誤差を許して判定する", () => {
    expect(isMultipleOf(0.07, 0.01)).toBe(true);
    expect(isMultipleOf(12.34, 0.01)).toBe(true);
    expect(isMultipleOf(0.051, 0.01)).toBe(false);
  });
});
