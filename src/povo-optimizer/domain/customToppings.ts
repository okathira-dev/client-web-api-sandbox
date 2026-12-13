/**
 * 利用者が追加するトッピング（期間限定など）。
 * 入力途中の文字列も保持し、検証に通ったものだけを計算に渡す。
 */

import {
  CUSTOM_CAPACITY_MAX_GB,
  CUSTOM_CAPACITY_MIN_GB,
  CUSTOM_PRICE_MAX_JPY,
  CUSTOM_PRICE_MIN_JPY,
  MAX_VALIDITY_DAYS,
  MIN_VALIDITY_DAYS,
} from "../consts/model";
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

/** min〜max の数値なら返す。空欄・数値でない・範囲外は null。 */
const parseInRange = (
  text: string,
  min: number,
  max: number,
): number | null => {
  if (text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
};

const formatLimit = (value: number) => value.toLocaleString("ja-JP");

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
      );
  if (capacity === null) {
    errors.capacity = `${CUSTOM_CAPACITY_MIN_GB}〜${formatLimit(CUSTOM_CAPACITY_MAX_GB)}GBで入力してください`;
  }

  let days: number | null = null;
  if (draft.periodKind === "days") {
    const value = Number(draft.daysText);
    if (
      Number.isInteger(value) &&
      value >= MIN_VALIDITY_DAYS &&
      value <= MAX_VALIDITY_DAYS
    ) {
      days = value;
    } else {
      errors.days = `${MIN_VALIDITY_DAYS}〜${MAX_VALIDITY_DAYS}の整数で入力してください`;
    }
  }

  const price = parseInRange(
    draft.priceText,
    CUSTOM_PRICE_MIN_JPY,
    CUSTOM_PRICE_MAX_JPY,
  );
  if (price === null) {
    errors.price = `${formatLimit(CUSTOM_PRICE_MIN_JPY)}〜${formatLimit(CUSTOM_PRICE_MAX_JPY)}円で入力してください`;
  }

  if (capacity === null || price === null) return { topping: null, errors };
  if (draft.periodKind === "days" && days === null) {
    return { topping: null, errors };
  }
  return {
    topping: {
      id: draft.id,
      name: draft.name.trim() || "追加トッピング",
      capacityGb: capacity,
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
