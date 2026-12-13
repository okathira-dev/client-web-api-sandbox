import {
  Box,
  Button,
  FormControlLabel,
  InputAdornment,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { useState } from "react";

import {
  CUSTOM_CAPACITY_MAX_GB,
  CUSTOM_CAPACITY_MIN_GB,
  CUSTOM_CAPACITY_STEP_GB,
  CUSTOM_PRICE_MAX_JPY,
  CUSTOM_PRICE_MIN_JPY,
  MAX_VALIDITY_DAYS,
  MIN_VALIDITY_DAYS,
} from "../../../consts/model";
import {
  type CustomToppingDraft,
  emptyCustomDraft,
  validateCustomTopping,
} from "../../../domain/customToppings";
import type { Topping } from "../../../domain/types";

type CustomToppingFormProps = {
  onAdd: (topping: Omit<Topping, "id" | "origin">) => void;
};

export const CustomToppingForm = ({ onAdd }: CustomToppingFormProps) => {
  const [draft, setDraft] = useState<CustomToppingDraft>(() =>
    emptyCustomDraft("draft"),
  );
  const [touched, setTouched] = useState(false);
  const { topping, errors } = validateCustomTopping(draft);
  const update = (patch: Partial<CustomToppingDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const showError = (key: keyof typeof errors) =>
    touched && errors[key] !== undefined;

  return (
    <Box
      component="form"
      aria-label="追加するトッピング"
      // 入力の可否は validateCustomTopping だけで判定する（ブラウザーの step 検証と食い違わないように）。
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTouched(true);
        if (!topping) return;
        const { id: _id, origin: _origin, ...rest } = topping;
        onAdd(rest);
        setDraft(emptyCustomDraft("draft"));
        setTouched(false);
      }}
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)" },
        gap: 1.5,
        alignItems: "start",
      }}
    >
      <TextField
        size="small"
        label="名前"
        placeholder="例：12GB（365日間・期間限定）"
        value={draft.name}
        onChange={(event) => update({ name: event.target.value })}
      />
      <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
        <TextField
          size="small"
          label="容量"
          type="number"
          disabled={draft.unlimited}
          value={draft.unlimited ? "" : draft.capacityText}
          error={showError("capacity")}
          helperText={showError("capacity") ? errors.capacity : undefined}
          onChange={(event) => update({ capacityText: event.target.value })}
          slotProps={{
            htmlInput: {
              min: CUSTOM_CAPACITY_MIN_GB,
              max: CUSTOM_CAPACITY_MAX_GB,
              step: CUSTOM_CAPACITY_STEP_GB,
              inputMode: "decimal",
            },
            input: {
              endAdornment: <InputAdornment position="end">GB</InputAdornment>,
            },
          }}
          sx={{ flex: 1 }}
        />
        <FormControlLabel
          control={
            <Switch
              checked={draft.unlimited}
              onChange={(event) => update({ unlimited: event.target.checked })}
            />
          }
          label="使い放題"
        />
      </Box>
      <TextField
        size="small"
        label="金額（税込）"
        type="number"
        value={draft.priceText}
        error={showError("price")}
        helperText={
          showError("price")
            ? errors.price
            : draft.periodKind === "monthly"
              ? "1か月（1回の自動購入）あたり"
              : "1回の購入あたり"
        }
        onChange={(event) => update({ priceText: event.target.value })}
        slotProps={{
          htmlInput: {
            min: CUSTOM_PRICE_MIN_JPY,
            max: CUSTOM_PRICE_MAX_JPY,
            step: 1,
            inputMode: "numeric",
          },
          input: {
            endAdornment: <InputAdornment position="end">円</InputAdornment>,
          },
        }}
      />
      <Box sx={{ gridColumn: { md: "span 2" } }}>
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          aria-label="期間の数え方"
          value={draft.periodKind}
          onChange={(_event, next: CustomToppingDraft["periodKind"] | null) => {
            if (next) update({ periodKind: next });
          }}
          sx={{ flexWrap: "wrap" }}
        >
          <ToggleButton value="days">購入時から日数で数える</ToggleButton>
          <ToggleButton value="monthly">毎月（暦月で自動購入）</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      {draft.periodKind === "days" ? (
        <TextField
          size="small"
          label="有効期間"
          type="number"
          value={draft.daysText}
          error={showError("days")}
          helperText={
            showError("days")
              ? errors.days
              : `${MIN_VALIDITY_DAYS}〜${MAX_VALIDITY_DAYS}日`
          }
          onChange={(event) => update({ daysText: event.target.value })}
          slotProps={{
            htmlInput: {
              min: MIN_VALIDITY_DAYS,
              max: MAX_VALIDITY_DAYS,
              step: 1,
              inputMode: "numeric",
            },
            input: {
              endAdornment: (
                <InputAdornment position="end">日間</InputAdornment>
              ),
            },
          }}
        />
      ) : (
        <Box />
      )}
      <Box sx={{ gridColumn: "1 / -1" }}>
        <Button
          type="submit"
          variant="contained"
          disabled={touched && !topping}
        >
          このトッピングを追加して計算する
        </Button>
      </Box>
    </Box>
  );
};
