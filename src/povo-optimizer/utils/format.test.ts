import {
  formatF1,
  formatSigned,
  formatStepGb,
  formatYen,
  roundForInput,
} from "./format";

describe("表示の書式", () => {
  test("円は丸めて桁区切りにする", () => {
    expect(formatYen(12044.6)).toBe("12,045");
    // 丸めて0になる負の値を「-0」と出さない。
    expect(formatYen(-0.4)).toBe("0");
  });

  test("符号つきの差は、表示上ゼロなら ±0 にする", () => {
    expect(formatSigned(1.26, formatF1)).toBe("+1.3");
    expect(formatSigned(-1234, formatYen)).toBe("−1,234");
    expect(formatSigned(-1e-12, formatF1)).toBe("±0");
    expect(formatSigned(0.04, formatF1)).toBe("±0");
  });

  test("0.01GB刻みの値は、小数があれば2桁にそろえる", () => {
    expect(formatStepGb(0.8)).toBe("0.80");
    expect(formatStepGb(12.05)).toBe("12.05");
    expect(formatStepGb(0.799999999)).toBe("0.80");
    expect(formatStepGb(200)).toBe("200");
  });

  test("入力欄に戻す数値は桁区切りなしで丸める", () => {
    expect(roundForInput(1234.567, 2)).toBe("1234.57");
  });
});
