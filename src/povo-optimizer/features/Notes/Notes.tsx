import { Box, Link, Typography } from "@mui/material";

import { CATALOG_CHECKED_ON, SOURCES } from "../../consts/catalog";

export const Notes = () => (
  <Box
    component="footer"
    sx={{
      mt: 4.5,
      pt: 1.75,
      borderTop: 1,
      borderColor: "divider",
      fontSize: 12.5,
      color: "text.secondary",
      "& li": { mb: 0.5 },
    }}
  >
    <Box component="ul" sx={{ pl: 2.5, m: 0 }}>
      <li>
        すべての有料トッピングの有効期限が切れた翌日から180日間、有料トッピングの購入等がない場合は、
        利用停止・契約解除の対象になることがあります（従量の通話・SMS料金の合計が税込660円を超える場合を除く）。
        このページの買い方はどれも有効なデータトッピングが常にある状態を保つため該当しませんが、
        トッピングを買わない期間を長く作る運用では注意してください。
      </li>
      <li>
        トッピングがないときの通信は最大128kbpsです。本計算は「高速通信で全量を賄う」前提で、128kbpsで凌ぐ分は差し引いていません。
      </li>
      <li>
        データ使い放題は、混雑時や動画・クラウドゲームなどの利用時に速度が制限される場合があります。
      </li>
      <li>
        サブスクの未使用分の繰り越しは公式に記載がないため、繰り越さないものとして計算しています。
      </li>
      <li>
        価格・ラインナップは変わることがあります。購入前に公式のトッピング一覧で確認してください。
      </li>
    </Box>
    <Typography sx={{ mt: 1.5, fontSize: 12.5 }}>
      出典（{CATALOG_CHECKED_ON} 確認）：
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, m: 0 }}>
      {SOURCES.map((source) => (
        <li key={source.url}>
          <Link
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ wordBreak: "break-all" }}
          >
            {source.label}
          </Link>
          （{source.asOf}）
        </li>
      ))}
    </Box>
  </Box>
);
