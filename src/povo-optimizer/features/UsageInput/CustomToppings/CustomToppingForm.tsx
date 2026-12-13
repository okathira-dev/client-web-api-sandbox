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
import { useRef, useState } from "react";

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
  type CustomToppingErrors,
  emptyCustomDraft,
  validateCustomTopping,
} from "../../../domain/customToppings";
import type { Topping } from "../../../domain/types";

type CustomToppingFormProps = {
  onAdd: (topping: Omit<Topping, "id" | "origin">) => void;
};

const formatLimit = (value: number) => value.toLocaleString("ja-JP");

const CAPACITY_HINT = `${CUSTOM_CAPACITY_MIN_GB}〜${formatLimit(CUSTOM_CAPACITY_MAX_GB)}GB（${CUSTOM_CAPACITY_STEP_GB}GB単位）`;
const PRICE_HINT = `${formatLimit(CUSTOM_PRICE_MIN_JPY)}〜${formatLimit(CUSTOM_PRICE_MAX_JPY)}円の整数`;
const DAYS_HINT = `${MIN_VALIDITY_DAYS}〜${MAX_VALIDITY_DAYS}日の整数`;

/** 画面の並び順。送信時に最初の誤りへフォーカスを移すのに使う。 */
const FIELD_ORDER = ["capacity", "price", "days"] as const;

export const CustomToppingForm = ({ onAdd }: CustomToppingFormProps) => {
  const [draft, setDraft] = useState<CustomToppingDraft>(() =>
    emptyCustomDraft("draft"),
  );
  const [touched, setTouched] = useState(false);
  const refs = {
    capacity: useRef<HTMLInputElement>(null),
    price: useRef<HTMLInputElement>(null),
    days: useRef<HTMLInputElement>(null),
  };
  const { topping, errors } = validateCustomTopping(draft);
  const update = (patch: Partial<CustomToppingDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const errorOf = (key: keyof CustomToppingErrors) =>
    touched ? errors[key] : undefined;

  return (
    <Box
      component="form"
      aria-label="追加するトッピング"
      // 入力の可否は validateCustomTopping だけで判定し、誤りは各欄の下に出す。
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTouched(true);
        if (!topping) {
          const first = FIELD_ORDER.find((key) => errors[key] !== undefined);
          if (first) refs[first].current?.focus();
          return;
        }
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
        label="名前（任意）"
        placeholder="例：12GB（365日間・期間限定）"
        value={draft.name}
        onChange={(event) => update({ name: event.target.value })}
      />
      <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
        <TextField
          size="small"
          label="容量"
          required={!draft.unlimited}
          disabled={draft.unlimited}
          value={draft.unlimited ? "" : draft.capacityText}
          inputRef={refs.capacity}
          error={errorOf("capacity") !== undefined}
          helperText={
            draft.unlimited
              ? "使い放題（容量は無制限）"
              : (errorOf("capacity") ?? CAPACITY_HINT)
          }
          onChange={(event) => update({ capacityText: event.target.value })}
          slotProps={{
            htmlInput: { inputMode: "decimal" },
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
          sx={{ mt: 0.5 }}
        />
      </Box>
      <TextField
        size="small"
        label="金額（税込）"
        required
        value={draft.priceText}
        inputRef={refs.price}
        error={errorOf("price") !== undefined}
        helperText={
          errorOf("price") ??
          `${PRICE_HINT}。${
            draft.periodKind === "monthly"
              ? "1か月（1回の自動購入）あたり"
              : "1回の購入あたり"
          }`
        }
        onChange={(event) => update({ priceText: event.target.value })}
        slotProps={{
          htmlInput: { inputMode: "numeric" },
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
          aria-label="有効期間の数え方"
          value={draft.periodKind}
          onChange={(_event, next: CustomToppingDraft["periodKind"] | null) => {
            if (next) update({ periodKind: next });
          }}
          sx={{ flexWrap: "wrap" }}
        >
          <ToggleButton value="days">買った日から日数で数える</ToggleButton>
          <ToggleButton value="monthly">毎月自動で買う</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      {draft.periodKind === "days" ? (
        <TextField
          size="small"
          label="有効期間"
          required
          value={draft.daysText}
          inputRef={refs.days}
          error={errorOf("days") !== undefined}
          helperText={errorOf("days") ?? DAYS_HINT}
          onChange={(event) => update({ daysText: event.target.value })}
          slotProps={{
            htmlInput: { inputMode: "numeric" },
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
        <Button type="submit" variant="contained">
          このトッピングを追加して計算する
        </Button>
      </Box>
    </Box>
  );
};
