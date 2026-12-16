/** テスト用の既定条件。 */

import { CATALOG_TOPPINGS, PRIME_BUNDLES } from "../../consts/catalog";
import type { PlanContext, Topping } from "../types";

export const contextOf = (
  overrides: Partial<Omit<PlanContext, "prime">> & {
    primeRequired?: boolean;
    bundlePricing?: PlanContext["prime"]["bundlePricing"];
    extraToppings?: readonly Topping[];
  } = {},
): PlanContext => ({
  toppings: [...CATALOG_TOPPINGS, ...(overrides.extraToppings ?? [])],
  bundles: overrides.bundles ?? PRIME_BUNDLES,
  prime: {
    required: overrides.primeRequired ?? false,
    bundlePricing: overrides.bundlePricing ?? "campaign",
  },
  horizonStart: overrides.horizonStart ?? "2026-12-01",
});
