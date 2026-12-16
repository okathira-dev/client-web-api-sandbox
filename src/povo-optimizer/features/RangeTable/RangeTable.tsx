import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";

import { useRangeTable, useWinnerTableUnavailable } from "../../atoms/state";
import { WinnerTableNote } from "../../components/WinnerTableNote";
import {
  AVG_MONTHLY_MAX_GB,
  AVG_MONTHLY_MIN_GB,
  WINNER_TABLE_MAX_GB,
  WINNER_TABLE_STEP_GB,
} from "../../consts/model";
import { monthlyCostOf } from "../../domain/conversions";
import type { RangeRow } from "../../domain/rangeTable";
import { formatStepGb, formatYen } from "../../utils/format";

const costRange = (from: number, to: number, format: (n: number) => string) =>
  Math.round(from) === Math.round(to)
    ? format(from)
    : `${format(from)}〜${format(to)}`;

export const RangeTable = () => {
  const rows = useRangeTable();
  const unavailable = useWinnerTableUnavailable();

  return (
    <Box sx={{ mt: 2.5 }}>
      <Typography
        component="h3"
        sx={{ fontWeight: 900, fontSize: 15.5, mb: 1 }}
      >
        月平均ごとのいちばん安い買い方（{AVG_MONTHLY_MIN_GB}〜
        {AVG_MONTHLY_MAX_GB}GB、{WINNER_TABLE_STEP_GB}GB刻み）
      </Typography>
      {rows ? <RangeRows rows={rows} /> : null}
      {unavailable ? (
        <WinnerTableNote unavailable={unavailable} what="この表" />
      ) : null}
    </Box>
  );
};

const RangeRows = ({ rows }: { rows: readonly RangeRow[] }) => (
  <>
    {/* 狭い画面では横にスクロールする。キーボードでもスクロールできるようフォーカスを受ける。 */}
    <TableContainer
      tabIndex={0}
      role="region"
      aria-label="月平均ごとのいちばん安い買い方の表（横にスクロールできます）"
    >
      <Table size="small" aria-label="月平均ごとのいちばん安い買い方">
        <TableHead>
          <TableRow>
            <TableCell>月平均</TableCell>
            <TableCell sx={{ minWidth: 220 }}>いちばん安い買い方</TableCell>
            <TableCell align="right">年平均</TableCell>
            <TableCell align="right">30日あたり</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={`${row.familyKey}-${row.fromGb}`}>
              <TableCell sx={{ whiteSpace: "nowrap", fontFamily: "monospace" }}>
                {row.toGb > row.fromGb
                  ? `${formatStepGb(row.fromGb)}〜${formatStepGb(row.toGb)}`
                  : formatStepGb(row.fromGb)}{" "}
                GB
              </TableCell>
              <TableCell>
                {row.familyLabel}
                {row.fillNames.length > 0 ? (
                  <Typography
                    component="span"
                    sx={{
                      display: "block",
                      fontSize: 13,
                      color: "text.secondary",
                    }}
                  >
                    買い足し：{row.fillNames.join("／")}
                    （月平均に応じて安いほう）
                  </Typography>
                ) : null}
              </TableCell>
              <TableCell
                align="right"
                sx={{ whiteSpace: "nowrap", fontFamily: "monospace" }}
              >
                {costRange(row.costFrom, row.costTo, formatYen)} 円
              </TableCell>
              <TableCell
                align="right"
                sx={{ whiteSpace: "nowrap", fontFamily: "monospace" }}
              >
                {costRange(
                  monthlyCostOf(row.costFrom),
                  monthlyCostOf(row.costTo),
                  formatYen,
                )}{" "}
                円
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
    <Typography sx={{ mt: 1, fontSize: 14, color: "text.secondary" }}>
      02の結論と同じ計算で、計算を始める日の設定も反映しています。各行は、その範囲を
      {WINNER_TABLE_STEP_GB}
      GB刻みで調べたすべての点でいちばん安かった買い方です（
      {WINNER_TABLE_MAX_GB}
      GBより上は、{AVG_MONTHLY_MAX_GB}
      GBまで最後の行の買い方が変わらないことを確かめています）。
    </Typography>
  </>
);
