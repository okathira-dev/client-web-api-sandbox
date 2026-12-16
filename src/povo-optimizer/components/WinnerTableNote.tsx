import { Typography } from "@mui/material";

import type { WinnerTableUnavailable } from "../atoms/state";

const textOf = (unavailable: WinnerTableUnavailable, what: string): string => {
  const { prime, custom, stale } = unavailable;
  if (stale) {
    return `月平均ごとの一覧が今の価格表と合っていない（作り直しが必要な）ため、${what}は出しません。入力した月平均での結果は、ほかのセクションで計算しています。`;
  }
  if (!prime && !custom) {
    return `この「計算を始める日」に合う月平均ごとの一覧がないため、${what}は出しません。`;
  }
  const cause =
    prime && custom
      ? "プライムが必要な設定で、トッピングも追加しているとき"
      : prime
        ? "プライムが必要な設定のとき"
        : "トッピングを追加しているとき";
  return `${cause}は、月平均ごとの一覧を計算しないため、${what}は出しません。入力した月平均での結果は、ほかのセクションで計算しています。`;
};

type WinnerTableNoteProps = {
  unavailable: WinnerTableUnavailable;
  /** 出さないもの（例：「この表」）。 */
  what: string;
};

/** 月平均ごとの一覧（標準トッピングだけ・プライム不要で生成済み）を使えないときの説明。 */
export const WinnerTableNote = ({
  unavailable,
  what,
}: WinnerTableNoteProps) => (
  <Typography sx={{ fontSize: 14, color: "text.secondary" }}>
    {textOf(unavailable, what)}
  </Typography>
);
