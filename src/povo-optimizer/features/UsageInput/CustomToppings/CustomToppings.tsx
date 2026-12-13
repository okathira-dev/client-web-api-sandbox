import { Box, Button, Divider, Stack, Typography } from "@mui/material";
import { useId } from "react";

import {
  useAddCustomTopping,
  useCustomToppings,
  useRemoveCustomTopping,
} from "../../../atoms/state";
import { LIMITED_TOPPING_PRESETS } from "../../../consts/catalog";
import {
  capacityLabelOf,
  periodLabelOf,
  priceUnitOf,
} from "../../../domain/toppingDisplay";
import { formatYen } from "../../../utils/format";
import { CustomToppingForm } from "./CustomToppingForm";

export const CustomToppings = () => {
  const toppings = useCustomToppings();
  const addTopping = useAddCustomTopping();
  const removeTopping = useRemoveCustomTopping();
  const headingId = useId();

  return (
    <Box sx={{ mt: 3 }}>
      <Divider sx={{ mb: 2 }} />
      <Typography
        id={headingId}
        component="h3"
        sx={{ fontWeight: 700, fontSize: 14 }}
      >
        トッピングを追加（期間限定など）
      </Typography>
      <Typography sx={{ fontSize: 12.5, color: "text.secondary", mb: 1.5 }}>
        カタログにないトッピングを、容量・期間の数え方・金額で足して計算に入れます。
        期間は「購入時から◯日間」か「毎月（暦月で自動購入するサブスク型）」のどちらかで数えます。
        使い放題型は容量を無制限にします（突発日の候補にもなります）。
      </Typography>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ flexWrap: "wrap", mb: 1.5 }}
      >
        {LIMITED_TOPPING_PRESETS.map((preset) => (
          <Button
            key={preset.label}
            size="small"
            variant="outlined"
            onClick={() => addTopping(preset.topping)}
          >
            ＋ {preset.label}
          </Button>
        ))}
      </Stack>
      <CustomToppingForm onAdd={addTopping} />
      {toppings.length > 0 ? (
        <Stack
          component="ul"
          aria-labelledby={headingId}
          spacing={1}
          sx={{ mt: 2, p: 0 }}
        >
          {toppings.map((topping) => (
            <Box
              component="li"
              key={topping.id}
              sx={{
                listStyle: "none",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 1.5,
                border: 1,
                borderColor: "divider",
                borderRadius: 2.5,
                px: 1.5,
                py: 1,
              }}
            >
              <Typography sx={{ fontWeight: 700, flex: 1, minWidth: 180 }}>
                {topping.name}
              </Typography>
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                {capacityLabelOf(topping)}・{periodLabelOf(topping)}・
                {formatYen(topping.price)}
                {priceUnitOf(topping)}
              </Typography>
              <Button
                size="small"
                color="error"
                variant="outlined"
                onClick={() => removeTopping(topping.id)}
              >
                削除
              </Button>
            </Box>
          ))}
        </Stack>
      ) : null}
    </Box>
  );
};
