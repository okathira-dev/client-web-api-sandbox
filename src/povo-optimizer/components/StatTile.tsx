import { Box, Typography } from "@mui/material";
import type { ReactNode } from "react";

type StatTileProps = {
  label: string;
  value: ReactNode;
  unit?: string;
};

export const StatTile = ({ label, value, unit }: StatTileProps) => (
  <Box sx={{ bgcolor: "action.hover", borderRadius: 2.5, px: 1.5, py: 1.25 }}>
    <Typography sx={{ fontSize: 12, fontWeight: 700, color: "text.secondary" }}>
      {label}
    </Typography>
    <Typography
      sx={{
        fontFamily: "monospace",
        fontVariantNumeric: "tabular-nums",
        fontSize: 19,
        fontWeight: 600,
        mt: 0.25,
      }}
    >
      {value}
      {unit ? (
        <Box
          component="span"
          sx={{
            fontSize: 12,
            color: "text.secondary",
            fontFamily: "inherit",
            ml: 0.5,
          }}
        >
          {unit}
        </Box>
      ) : null}
    </Typography>
  </Box>
);

export const StatGrid = ({ children }: { children: ReactNode }) => (
  <Box
    sx={{
      display: "grid",
      gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" },
      gap: 1.25,
    }}
  >
    {children}
  </Box>
);
