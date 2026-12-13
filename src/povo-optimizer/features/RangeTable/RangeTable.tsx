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

import { useRangeTable } from "../../atoms/state";
import { monthlyCostOf } from "../../domain/conversions";
import { formatF1, formatYen } from "../../utils/format";

const costRange = (from: number, to: number, format: (n: number) => string) =>
  Math.round(from) === Math.round(to)
    ? format(from)
    : `${format(from)}〜${format(to)}`;

export const RangeTable = () => {
  const rows = useRangeTable();

  return (
    <Box sx={{ mt: 2.5 }}>
      <Typography
        component="h3"
        sx={{ fontWeight: 900, fontSize: 15.5, mb: 1 }}
      >
        月平均ごとの最適（0.3〜120GB、0.1GB刻み）
      </Typography>
      <TableContainer>
        <Table size="small" aria-label="月平均ごとの最適な買い方">
          <TableHead>
            <TableRow>
              <TableCell>月平均</TableCell>
              <TableCell>最適の買い方</TableCell>
              <TableCell align="right">年コスト</TableCell>
              <TableCell align="right">30日あたり</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.familyKey}-${row.fromGb}`}>
                <TableCell
                  sx={{ whiteSpace: "nowrap", fontFamily: "monospace" }}
                >
                  {formatF1(row.fromGb)}〜
                  {row.toGb >= 119.95 ? "120+" : formatF1(row.toGb)} GB
                </TableCell>
                <TableCell>
                  {row.familyLabel}
                  {row.fillNames.length > 0 ? (
                    <Typography
                      component="span"
                      sx={{
                        display: "block",
                        fontSize: 12,
                        color: "text.secondary",
                      }}
                    >
                      不足分：{row.fillNames.join("／")}
                      （月平均に応じて最安のもの）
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
      <Typography sx={{ mt: 1, fontSize: 12.5, color: "text.secondary" }}>
        結論と同じ評価で、プライム・追加トッピング・開始日の設定も反映しています。
      </Typography>
    </Box>
  );
};
