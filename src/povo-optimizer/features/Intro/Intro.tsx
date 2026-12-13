import { Box, Chip, Stack, Typography } from "@mui/material";

import { PRICE_AS_OF } from "../../consts/catalog";
import { parseIsoDate } from "../../utils/date";

const priceDate = (() => {
  const parts = parseIsoDate(PRICE_AS_OF);
  return parts ? `${parts.year}年${parts.month}月${parts.day}日` : PRICE_AS_OF;
})();

const CHIPS = [
  `価格時点 ${priceDate}（税込）`,
  "基本料0円前提（通話料・SMSは含まない）",
  "購入は残量が尽きた時点（ジャストインタイム）",
  "換算は 月＝30日・年＝365日",
  "サブスクだけは暦月で更新",
];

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
      月平均の使用量を入れると、povo2.0 のデータトッピングの買い方をすべて比べ、
      長く使い続けたときの年コストが最小になる買い方を1つに決めます。月平均がどこまで変わると最適が切り替わるか、
      旅行などで特定の日・期間だけ多く使うときにどう買うのが安いか（使い放題や専用トッピングで逃がす案を含む）も計算します。
      Amazonプライムの要否と、期間限定などのトッピングの追加にも対応します。計算はすべてブラウザー内で行い、入力は送信しません。
    </Typography>
    <Stack
      direction="row"
      useFlexGap
      spacing={1}
      sx={{ flexWrap: "wrap", mt: 1.5 }}
    >
      {CHIPS.map((label) => (
        <Chip key={label} size="small" variant="outlined" label={label} />
      ))}
    </Stack>
  </Box>
);
