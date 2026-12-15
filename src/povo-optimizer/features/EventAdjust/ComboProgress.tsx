import { Box, LinearProgress, Typography } from "@mui/material";

import { useComboProgress } from "../../atoms/state";

/**
 * 併用案を探している間のゲージ。進み具合は探索の段階と調べ終えた枝の割合から見積もった目安で、
 * 時間に比例するとは限らない（途中で止まって見えたり、急に進んだりする）。
 */
export const ComboProgress = () => {
  const fraction = useComboProgress();
  // 終わるまでは 100% と出さない。
  const percent = Math.min(Math.floor(fraction * 100), 99);

  return (
    <>
      <Box
        sx={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 1,
        }}
      >
        <Typography sx={{ fontSize: 14, color: "text.secondary" }}>
          イベント分を別に買う組み合わせを計算しています…
        </Typography>
        {/* 読み上げが続かないよう、数字は読み上げ対象から外す（ゲージの値で伝える）。 */}
        <Typography
          aria-hidden
          sx={{
            fontSize: 14,
            color: "text.secondary",
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
          }}
        >
          目安 {percent}%
        </Typography>
      </Box>
      <LinearProgress
        variant="determinate"
        value={percent}
        aria-label="計算の進み具合"
        aria-valuetext={`目安 ${percent}%`}
        sx={{
          mt: 0.75,
          "& .MuiLinearProgress-bar": { transition: "transform 0.2s linear" },
        }}
      />
    </>
  );
};
