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
import { useId } from "react";

import { usePlanContext } from "../../atoms/state";
import {
  EXCLUDED_TOPPING_NOTES,
  PRICE_AS_OF,
  PRIME_STANDALONE_ANNUAL_JPY,
} from "../../consts/catalog";
import {
  capacityLabelOf,
  periodLabelOf,
  priceUnitOf,
} from "../../domain/toppingDisplay";
import { formatYen } from "../../utils/format";

export const CatalogTable = () => {
  const { toppings, bundles } = usePlanContext();
  const headingId = useId();

  return (
    <Box component="section" aria-labelledby={headingId}>
      <Typography
        id={headingId}
        component="h2"
        sx={{ fontSize: 20, fontWeight: 900, mb: 1 }}
      >
        対象トッピング（{PRICE_AS_OF.replaceAll("-", "/")} 時点・税込）
      </Typography>
      {/* 狭い画面では横にスクロールする。キーボードでもスクロールできるようフォーカスを受ける。 */}
      <TableContainer
        tabIndex={0}
        role="region"
        aria-label="計算に使うトッピングの表（横にスクロールできます）"
      >
        <Table size="small" aria-label="計算に使うトッピング">
          <TableHead>
            <TableRow>
              <TableCell sx={{ minWidth: 160 }}>トッピング</TableCell>
              <TableCell align="right">容量</TableCell>
              <TableCell>有効期間</TableCell>
              <TableCell align="right">料金</TableCell>
              <TableCell align="right">1GB単価</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {toppings.map((topping) => (
              <TableRow key={topping.id}>
                <TableCell>
                  {topping.name}
                  {topping.origin === "custom" ? "（追加）" : ""}
                </TableCell>
                <TableCell align="right">{capacityLabelOf(topping)}</TableCell>
                <TableCell>{periodLabelOf(topping)}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                  {formatYen(topping.price)} {priceUnitOf(topping)}
                </TableCell>
                <TableCell align="right">
                  {Number.isFinite(topping.capacityGb)
                    ? `${formatYen(topping.price / topping.capacityGb)} 円`
                    : "—"}
                </TableCell>
              </TableRow>
            ))}
            {bundles.map((bundle) => (
              <TableRow key={bundle.id}>
                <TableCell>{bundle.name}（Amazonプライム1年間付き）</TableCell>
                <TableCell align="right">
                  {capacityLabelOf(
                    toppings.find((t) => t.id === bundle.baseId) ?? {
                      capacityGb: Number.NaN,
                    },
                  )}
                </TableCell>
                <TableCell>購入から365日間（次に買えるのは365日後）</TableCell>
                <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                  {formatYen(bundle.campaignPrice)} 円
                  <Typography
                    component="span"
                    sx={{
                      display: "block",
                      fontSize: 11.5,
                      color: "text.secondary",
                    }}
                  >
                    通常価格 {formatYen(bundle.regularPrice)} 円
                  </Typography>
                </TableCell>
                <TableCell align="right">—</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Box
        component="ul"
        sx={{ mt: 1, fontSize: 12.5, color: "text.secondary", pl: 2.5 }}
      >
        <li>
          プライム付きトッピングのキャンペーン価格はデータ料金＋3,500円、通常価格はデータ料金＋
          {formatYen(PRIME_STANDALONE_ANNUAL_JPY)}
          円（プライム単独の年会費と同額）です。
        </li>
        {EXCLUDED_TOPPING_NOTES.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </Box>
    </Box>
  );
};
