import { Box, Typography } from "@mui/material";

import { PRICE_AS_OF } from "../../consts/catalog";
import { japaneseDateOf } from "../../utils/date";

export const Intro = () => (
  <Box
    component="header"
    sx={{ pb: 2.25, borderBottom: 3, borderColor: "text.primary" }}
  >
    <Typography
      component="h1"
      sx={{
        fontSize: "clamp(24px, 5vw, 36px)",
        fontWeight: 900,
        lineHeight: 1.25,
        pr: 6,
      }}
    >
      povo最適プラン計算
    </Typography>
    <Typography
      // 狭い画面では右上の SocialIcons と重ならないよう余白を取る。
      sx={{
        mt: 1,
        color: "text.secondary",
        maxWidth: "46em",
        pr: { xs: 4, md: 0 },
      }}
    >
      月平均の使用量を入れると、povo2.0
      のデータトッピングをいちばん安く買う方法を計算します。旅行などで多く使う日がある場合や、Amazonプライムも必要な場合にも対応します。
    </Typography>
    <Typography sx={{ mt: 0.75, fontSize: 12.5, color: "text.secondary" }}>
      価格は{japaneseDateOf(PRICE_AS_OF)}
      時点（税込）。計算はブラウザー内で行い、入力した内容は送信しません。前提は「07
      計算のしくみ」にまとめています。
    </Typography>
  </Box>
);
