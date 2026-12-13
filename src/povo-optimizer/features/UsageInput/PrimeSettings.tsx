import {
  Box,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useId } from "react";

import {
  useBundlePricing,
  usePrimeRequired,
  useSetBundlePricing,
  useSetPrimeRequired,
} from "../../atoms/state";
import { PRIME_STANDALONE_ANNUAL_JPY } from "../../consts/catalog";
import type { BundlePricing } from "../../domain/types";
import { formatYen } from "../../utils/format";

export const PrimeSettings = () => {
  const required = usePrimeRequired();
  const setRequired = useSetPrimeRequired();
  const pricing = useBundlePricing();
  const setPricing = useSetBundlePricing();
  const primeLabelId = useId();
  const pricingLabelId = useId();

  return (
    <Box>
      <Typography id={primeLabelId} sx={{ fontWeight: 700, fontSize: 14 }}>
        Amazonプライム（1年間）も必要か
      </Typography>
      <Typography sx={{ fontSize: 12.5, color: "text.secondary", mb: 1.5 }}>
        「必要」では、単独加入（年{formatYen(PRIME_STANDALONE_ANNUAL_JPY)}
        円）とプライム付きトッピングも含めた総額で比べます。プライム付きトッピングは
        買った日から365日たつまで買い直せないため、年1回だけ買うものとして扱います。
      </Typography>
      <ToggleButtonGroup
        exclusive
        color="primary"
        value={required ? "yes" : "no"}
        aria-labelledby={primeLabelId}
        onChange={(_event, next: string | null) => {
          if (next) setRequired(next === "yes");
        }}
      >
        <ToggleButton value="no">不要（データのみ）</ToggleButton>
        <ToggleButton value="yes">必要（総額で比較）</ToggleButton>
      </ToggleButtonGroup>
      {required ? (
        <Box sx={{ mt: 2 }}>
          <Typography
            id={pricingLabelId}
            sx={{ fontWeight: 700, fontSize: 13 }}
          >
            プライム付きトッピングの価格
          </Typography>
          <Typography sx={{ fontSize: 12.5, color: "text.secondary", mb: 1 }}>
            現在は終了時期未定のキャンペーン価格（データ料金＋3,500円）です。
            終了後を見込むなら通常価格（データ料金＋5,900円）で計算できます。
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            color="primary"
            value={pricing}
            aria-labelledby={pricingLabelId}
            onChange={(_event, next: BundlePricing | null) => {
              if (next) setPricing(next);
            }}
          >
            <ToggleButton value="campaign">キャンペーン価格</ToggleButton>
            <ToggleButton value="regular">通常価格</ToggleButton>
          </ToggleButtonGroup>
        </Box>
      ) : null}
      <Typography sx={{ mt: 1.5, fontSize: 13, color: "text.secondary" }}>
        {required
          ? "いまは、プライムの年会費を含めた総額で比べています。"
          : "いまは、データ料金だけで比べています。"}
      </Typography>
    </Box>
  );
};
