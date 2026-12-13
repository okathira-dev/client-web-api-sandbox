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
            htmlInput: { min: 0, step: 0.1, inputMode: "decimal" },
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
          htmlInput: { min: 0, step: 1, inputMode: "numeric" },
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
          helperText={showError("days") ? errors.days : undefined}
          onChange={(event) => update({ daysText: event.target.value })}
          slotProps={{
            htmlInput: { min: 1, max: 365, step: 1, inputMode: "numeric" },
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
