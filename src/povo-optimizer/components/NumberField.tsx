import { InputAdornment, TextField } from "@mui/material";
import { useEffect, useRef, useState } from "react";

import { parseNumberText } from "../utils/number";

type NumberFieldProps = {
  label: string;
  value: number;
  /** 表示用の文字列にする（入力中でないときだけ反映）。 */
  format: (value: number) => string;
  /** 範囲内の数値として読めた入力だけを渡す。 */
  onCommit: (value: number) => void;
  min: number;
  max: number;
  /** 整数だけを受け付ける。 */
  integer?: boolean;
  /** 小数をこの桁数までに限る。 */
  maxDecimals?: number;
  unit?: string;
  /** 入力できる範囲の案内（例：「0.01〜200GB」）。エラーがないときに表示する。 */
  rangeText: string;
  size?: "small" | "medium";
  fullWidth?: boolean;
};

/** 小数が digits 桁より多いか（浮動小数の誤差は無視する）。 */
const hasMoreDecimals = (value: number, digits: number): boolean => {
  const scaled = value * 10 ** digits;
  return Math.abs(scaled - Math.round(scaled)) > 1e-6;
};

const errorOf = (
  parsed: number | null,
  min: number,
  max: number,
  integer: boolean,
  maxDecimals: number | undefined,
  rangeText: string,
): string | null => {
  if (parsed === null) return `数値を入力してください（${rangeText}）`;
  if (parsed < min || parsed > max) {
    return `${rangeText}の範囲で入力してください`;
  }
  if (integer && !Number.isInteger(parsed)) {
    return `整数で入力してください（${rangeText}）`;
  }
  if (maxDecimals !== undefined && hasMoreDecimals(parsed, maxDecimals)) {
    return `小数${maxDecimals}桁までで入力してください（${rangeText}）`;
  }
  return null;
};

/**
 * 数値の入力欄。入力途中の文字列（「1.」など）を壊さないよう、編集中は手元の文字列を保つ。
 * 範囲外・数値でない入力は計算に渡さず、欄にエラーを出す（勝手に丸めない）。
 * type="number" はホイールで値が変わるなどの問題があるため、テキスト入力で数値を検証する。
 */
export const NumberField = ({
  label,
  value,
  format,
  onCommit,
  min,
  max,
  integer = false,
  maxDecimals,
  unit,
  rangeText,
  size = "small",
  fullWidth = false,
}: NumberFieldProps) => {
  const [text, setText] = useState(() => format(value));
  const [error, setError] = useState<string | null>(null);
  const editing = useRef(false);
  const lastValue = useRef(value);

  // 外から値が変わったとき（連動する欄の入力など）は、編集中でなければ表示を合わせる。
  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    if (!editing.current) {
      setText(format(value));
      setError(null);
    }
  }, [format, value]);

  return (
    <TextField
      label={label}
      size={size}
      fullWidth={fullWidth}
      value={text}
      error={error !== null}
      helperText={
        error === null ? rangeText : `${error}。計算には直前の値を使っています`
      }
      onFocus={() => {
        editing.current = true;
      }}
      onBlur={() => {
        editing.current = false;
        // 正しい入力なら、表示の桁をそろえる。誤りのある入力はそのまま残す。
        if (error === null) setText(format(value));
      }}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const parsed = parseNumberText(next);
        const message = errorOf(
          parsed,
          min,
          max,
          integer,
          maxDecimals,
          rangeText,
        );
        setError(message);
        if (message === null && parsed !== null) {
          lastValue.current = parsed;
          onCommit(parsed);
        }
      }}
      slotProps={{
        htmlInput: { inputMode: integer ? "numeric" : "decimal" },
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
