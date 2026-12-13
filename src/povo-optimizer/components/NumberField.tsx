import { InputAdornment, TextField } from "@mui/material";
import { useEffect, useState } from "react";

type NumberFieldProps = {
  label: string;
  value: number;
  /** 表示用の文字列にする（入力中でないときだけ反映）。 */
  format: (value: number) => string;
  /** 数値として読めた入力を渡す。null を返すと受け付けない。 */
  onCommit: (value: number) => void;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  size?: "small" | "medium";
  fullWidth?: boolean;
  helperText?: string;
};

/**
 * 入力途中の文字列（「1.」など）を壊さないよう、編集中は手元の文字列を保ち、
 * それ以外のときは外から来た値を表示する数値入力。
 */
export const NumberField = ({
  label,
  value,
  format,
  onCommit,
  unit,
  step,
  min,
  max,
  size = "small",
  fullWidth = false,
  helperText,
}: NumberFieldProps) => {
  const [text, setText] = useState(() => format(value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(format(value));
  }, [editing, format, value]);

  return (
    <TextField
      label={label}
      type="number"
      size={size}
      fullWidth={fullWidth}
      value={text}
      helperText={helperText}
      onFocus={() => setEditing(true)}
      onBlur={() => setEditing(false)}
      onChange={(event) => {
        setText(event.target.value);
        const parsed = Number.parseFloat(event.target.value);
        if (Number.isFinite(parsed)) onCommit(parsed);
      }}
      slotProps={{
        htmlInput: { step, min, max, inputMode: "decimal" },
        input: unit
          ? {
              endAdornment: (
                <InputAdornment position="end">{unit}</InputAdornment>
              ),
            }
          : undefined,
      }}
    />
  );
};
