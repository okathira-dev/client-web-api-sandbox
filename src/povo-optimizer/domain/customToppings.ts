/**
 * 利用者が追加するトッピング（期間限定など）。
 * 入力途中の文字列も保持し、検証に通ったものだけを計算に渡す。
 */

import {
  CUSTOM_CAPACITY_MAX_GB,
  CUSTOM_CAPACITY_MIN_GB,
  CUSTOM_CAPACITY_STEP_GB,
  CUSTOM_PRICE_MAX_JPY,
  CUSTOM_PRICE_MIN_JPY,
  MAX_VALIDITY_DAYS,
  MIN_VALIDITY_DAYS,
} from "../consts/model";
import { isMultipleOf, parseNumberText } from "../utils/number";
import type { Topping } from "./types";

export type CustomToppingDraft = {
  id: string;
  name: string;
  unlimited: boolean;
  capacityText: string;
  periodKind: "days" | "monthly";
  daysText: string;
  priceText: string;
};

export type CustomToppingErrors = Partial<
  Record<"capacity" | "days" | "price", string>
>;

/** min〜max で step の整数倍の数値なら返す。空欄・数値でない・範囲外・刻みに合わないものは null。 */
const parseInRange = (
  text: string,
  min: number,
  max: number,
  step: number,
): number | null => {
  const value = parseNumberText(text);
  return value !== null &&
    value >= min &&
    value <= max &&
    isMultipleOf(value, step)
    ? value
    : null;
};

const formatLimit = (value: number) => value.toLocaleString("ja-JP");

/** 容量の刻みの逆数（0.01GB 刻みなら 100）。 */
const CAPACITY_SCALE = Math.round(1 / CUSTOM_CAPACITY_STEP_GB);

export const validateCustomTopping = (
  draft: CustomToppingDraft,
): { topping: Topping | null; errors: CustomToppingErrors } => {
  const errors: CustomToppingErrors = {};
  const capacity = draft.unlimited
    ? Number.POSITIVE_INFINITY
    : parseInRange(
        draft.capacityText,
        CUSTOM_CAPACITY_MIN_GB,
        CUSTOM_CAPACITY_MAX_GB,
        CUSTOM_CAPACITY_STEP_GB,
      );
  if (capacity === null) {
    errors.capacity = `${CUSTOM_CAPACITY_MIN_GB}〜${formatLimit(CUSTOM_CAPACITY_MAX_GB)}GB（${CUSTOM_CAPACITY_STEP_GB}GB単位）で入力してください`;
  }

  let days: number | null = null;
  if (draft.periodKind === "days") {
    const value = parseNumberText(draft.daysText);
    if (
      value !== null &&
      Number.isInteger(value) &&
      value >= MIN_VALIDITY_DAYS &&
      value <= MAX_VALIDITY_DAYS
    ) {
      days = value;
    } else {
      errors.days = `${MIN_VALIDITY_DAYS}〜${MAX_VALIDITY_DAYS}の整数で入力してください`;
    }
  }

  // 探索の下限は金額が整数円である前提で切り捨てるので、誤差の範囲で整数に近い値（2.0000001 など）も受け付けない。
  const parsedPrice = parseInRange(
    draft.priceText,
    CUSTOM_PRICE_MIN_JPY,
    CUSTOM_PRICE_MAX_JPY,
    1,
  );
  const price =
    parsedPrice !== null && Number.isInteger(parsedPrice) ? parsedPrice : null;
  if (price === null) {
    errors.price = `${formatLimit(CUSTOM_PRICE_MIN_JPY)}〜${formatLimit(CUSTOM_PRICE_MAX_JPY)}円の整数で入力してください`;
  }

  if (capacity === null || price === null) return { topping: null, errors };
  if (draft.periodKind === "days" && days === null) {
    return { topping: null, errors };
  }
  return {
    topping: {
      id: draft.id,
      name: draft.name.trim() || "追加トッピング",
      // 刻み（0.01GB）に丸めて、浮動小数の誤差を残さない。
      capacityGb: Number.isFinite(capacity)
        ? Math.round(capacity * CAPACITY_SCALE) / CAPACITY_SCALE
        : capacity,
      period:
        draft.periodKind === "monthly"
          ? { kind: "monthly" }
          : { kind: "days", days: days as number },
      price,
      origin: "custom",
    },
    errors,
  };
};

export const draftOfTopping = (
  id: string,
  topping: Omit<Topping, "id" | "origin">,
): CustomToppingDraft => ({
  id,
  name: topping.name,
  unlimited: !Number.isFinite(topping.capacityGb),
  capacityText: Number.isFinite(topping.capacityGb)
    ? String(topping.capacityGb)
    : "",
  periodKind: topping.period.kind,
  daysText: topping.period.kind === "days" ? String(topping.period.days) : "30",
  priceText: String(topping.price),
});

export const emptyCustomDraft = (id: string): CustomToppingDraft => ({
  id,
  name: "",
  unlimited: false,
  capacityText: "",
  periodKind: "days",
  daysText: "30",
  priceText: "",
});
