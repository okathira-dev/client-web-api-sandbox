import { Box, Button, Stack, Typography } from "@mui/material";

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
  return (
    <Box>
      <Typography sx={{ fontSize: 12.5, color: "text.secondary", mb: 1.5 }}>
        一覧にないトッピング（期間限定など）を、容量・有効期間・金額を指定して比較に加えます。
        有効期間は「買った日から◯日間」か「毎月自動で買う」のどちらかで数えます。
        使い放題にすると容量は無制限として扱い、多く使う日の買い方の候補にもなります。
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
          aria-label="追加したトッピング"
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
