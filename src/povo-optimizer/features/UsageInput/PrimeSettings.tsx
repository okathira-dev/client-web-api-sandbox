import { ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { useId } from "react";

import { usePrimeRequired, useSetPrimeRequired } from "../../atoms/state";
import { PRIME_STANDALONE_ANNUAL_JPY } from "../../consts/catalog";
import { formatYen } from "../../utils/format";

export const PrimeSettings = () => {
  const required = usePrimeRequired();
  const setRequired = useSetPrimeRequired();
  const labelId = useId();

  return (
    <>
      <Typography sx={{ fontSize: 14, color: "text.secondary", mb: 1.5 }}>
        「必要」にすると、単独加入（年{formatYen(PRIME_STANDALONE_ANNUAL_JPY)}
        円）とプライム付きトッピングも含めた総額で、入力した月平均の買い方を比べます。プライム付きトッピングは
        買った日から365日たつまで買い直せないため、年1回だけ買うものとして扱います。月平均ごとの表・切り替わりの目安・グラフの最安の線は、プライム不要のときだけ出します。
      </Typography>
      <Typography
        id={labelId}
        component="span"
        sx={{ display: "block", fontWeight: 700, fontSize: 14, mb: 1 }}
      >
        Amazonプライム（1年間）も必要か
      </Typography>
      <ToggleButtonGroup
        exclusive
        color="primary"
        value={required ? "yes" : "no"}
        aria-labelledby={labelId}
        onChange={(_event, next: string | null) => {
          if (next) setRequired(next === "yes");
        }}
      >
        <ToggleButton value="no">不要（データのみ）</ToggleButton>
        <ToggleButton value="yes">必要（総額で比較）</ToggleButton>
      </ToggleButtonGroup>
    </>
  );
};
