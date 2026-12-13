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
      gridTemplateColumns: "34px 1fr auto",
      columnGap: 1.5,
      rowGap: 0.75,
      alignItems: "center",
      px: 1.75,
      py: 1.5,
      borderRadius: 3,
      borderWidth: highlighted ? 2 : 1,
      borderColor: highlighted ? "primary.main" : "divider",
      listStyle: "none",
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
    <Box sx={{ textAlign: "right" }}>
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

export const RankList = ({ children }: { children: ReactNode }) => (
  <Box
    component="ol"
    sx={{ display: "flex", flexDirection: "column", gap: 1, p: 0, m: 0 }}
  >
    {children}
  </Box>
);
