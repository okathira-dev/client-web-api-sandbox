/** トッピングの容量・期間の表記。 */

import type { Topping } from "./types";

export const capacityLabelOf = (topping: Pick<Topping, "capacityGb">) =>
  Number.isFinite(topping.capacityGb)
    ? `${topping.capacityGb} GB`
    : "無制限（使い放題）";

export const periodLabelOf = (topping: Pick<Topping, "period">) =>
  topping.period.kind === "monthly"
    ? "毎月（暦月で自動購入）"
    : `購入から${topping.period.days}日間`;

export const priceUnitOf = (topping: Pick<Topping, "period">) =>
  topping.period.kind === "monthly" ? "円/月" : "円";
