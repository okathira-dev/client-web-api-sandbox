import {
  type CustomToppingDraft,
  emptyCustomDraft,
  validateCustomTopping,
} from "./customToppings";

const draft = (patch: Partial<CustomToppingDraft>): CustomToppingDraft => ({
  ...emptyCustomDraft("x"),
  capacityText: "1",
  priceText: "100",
  ...patch,
});

describe("追加トッピングの検証", () => {
  test.each(["0.01", "0.05", "12.34", "100000"])(
    "容量 %s GB は受け付ける",
    (capacityText) => {
      expect(
        validateCustomTopping(draft({ capacityText })).topping,
      ).not.toBeNull();
    },
  );

  test.each(["１２．５", " 12.5 "])(
    "全角の数字や前後の空白も受け付ける（%s）",
    (capacityText) => {
      expect(
        validateCustomTopping(draft({ capacityText })).topping?.capacityGb,
      ).toBe(12.5);
    },
  );

  test.each(["", "0", "0.001", "0.051", "-1", "100001", "abc", "1e3"])(
    "容量 %s は受け付けない",
    (capacityText) => {
      const { topping, errors } = validateCustomTopping(
        draft({ capacityText }),
      );
      expect(topping).toBeNull();
      expect(errors.capacity).toBeDefined();
    },
  );

  test("使い放題なら容量は見ない", () => {
    const { topping } = validateCustomTopping(
      draft({ unlimited: true, capacityText: "" }),
    );
    expect(topping?.capacityGb).toBe(Number.POSITIVE_INFINITY);
  });

  test.each([
    ["1", true],
    ["365", true],
    ["0", false],
    ["366", false],
    ["7.5", false],
  ] as const)("有効期間 %s 日：%s", (daysText, ok) => {
    const { topping, errors } = validateCustomTopping(draft({ daysText }));
    expect(topping !== null).toBe(ok);
    expect(errors.days === undefined).toBe(ok);
  });

  test("毎月（暦月）は日数を見ない", () => {
    const { topping } = validateCustomTopping(
      draft({ periodKind: "monthly", daysText: "" }),
    );
    expect(topping?.period).toEqual({ kind: "monthly" });
  });

  test.each([
    ["0", false],
    ["1", true],
    ["10000000", true],
    ["10000001", false],
    ["100.4", false],
    ["2.0000001", false],
    ["1,000", true],
    ["１０００", true],
  ] as const)("金額 %s 円：%s", (priceText, ok) => {
    expect(validateCustomTopping(draft({ priceText })).topping !== null).toBe(
      ok,
    );
  });
});
