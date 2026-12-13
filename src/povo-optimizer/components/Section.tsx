import { Box, Typography } from "@mui/material";
import { type ReactNode, useId } from "react";

type SectionProps = {
  no: string;
  title: string;
  sub?: string;
  children: ReactNode;
};

/** 番号付き見出しを持つページのセクション。見出しの id は自動で振る。 */
export const Section = ({ no, title, sub, children }: SectionProps) => {
  const headingId = useId();

  return (
    <Box component="section" aria-labelledby={headingId}>
      <Box
        sx={{
          display: "flex",
          alignItems: "baseline",
          flexWrap: "wrap",
          gap: 1.25,
          mb: 1.5,
        }}
      >
        <Box
          component="span"
          sx={{
            fontFamily: "monospace",
            fontWeight: 600,
            fontSize: 13,
            color: "primary.main",
            border: 1.5,
            borderColor: "primary.main",
            borderRadius: 1.5,
            px: 0.875,
          }}
        >
          {no}
        </Box>
        <Typography
          id={headingId}
          component="h2"
          sx={{ fontSize: 20, fontWeight: 900 }}
        >
          {title}
        </Typography>
        {sub ? (
          <Typography
            component="span"
            sx={{ fontSize: 14, color: "text.secondary" }}
          >
            {sub}
          </Typography>
        ) : null}
      </Box>
      {children}
    </Box>
  );
};
