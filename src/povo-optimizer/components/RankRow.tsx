import { Box, Paper, Typography } from "@mui/material";
import type { ReactNode } from "react";

type RankRowProps = {
  position: number;
  name: ReactNode;
  detail: ReactNode;
  price: string;
  priceSub: string;
  note: ReactNode;
  highlighted?: boolean;
};

/**
 * 順位表の1行。狭い画面では金額を名前の下に回し、名前の幅を確保する。
 * 名前は長い英数字でも折り返す（WCAG 1.4.10 リフロー）。
 */
export const RankRow = ({
  position,
  name,
  detail,
  price,
  priceSub,
  note,
  highlighted = false,
}: RankRowProps) => (
  <Paper
    component="li"
    variant="outlined"
    sx={{
      display: "grid",
      gridTemplateColumns: {
        xs: "28px minmax(0, 1fr)",
        sm: "34px minmax(0, 1fr) auto",
      },
      columnGap: 1.5,
      rowGap: 0.75,
      alignItems: "center",
      px: 1.75,
      py: 1.5,
      borderRadius: 3,
      borderWidth: highlighted ? 2 : 1,
      borderColor: highlighted ? "primary.main" : "divider",
      listStyle: "none",
      overflowWrap: "anywhere",
    }}
  >
    <Typography
      sx={{
        fontFamily: "monospace",
        fontWeight: 600,
        fontSize: 17,
        textAlign: "center",
        color: highlighted ? "primary.main" : "text.secondary",
      }}
    >
      {position}
    </Typography>
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontWeight: 700, fontSize: 14.5, lineHeight: 1.4 }}>
        {name}
      </Typography>
      <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
        {detail}
      </Typography>
    </Box>
    <Box
      sx={{
        gridColumn: { xs: "2", sm: "auto" },
        textAlign: { xs: "left", sm: "right" },
      }}
    >
      <Typography
        sx={{
          fontFamily: "monospace",
          fontWeight: 600,
          fontSize: 18,
          whiteSpace: "nowrap",
        }}
      >
        {price}
      </Typography>
      <Typography
        sx={{ fontFamily: "monospace", fontSize: 12, color: "text.secondary" }}
      >
        {priceSub}
      </Typography>
    </Box>
    <Typography
      sx={{ gridColumn: "2 / -1", fontSize: 12.5, color: "text.secondary" }}
    >
      {note}
    </Typography>
  </Paper>
);

export const RankList = ({
  label,
  children,
}: {
  /** 一覧の名前（支援技術向け）。 */
  label: string;
  children: ReactNode;
}) => (
  <Box
    component="ol"
    aria-label={label}
    sx={{ display: "flex", flexDirection: "column", gap: 1, p: 0, m: 0 }}
  >
    {children}
  </Box>
);
