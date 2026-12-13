import { Box, Paper, Slider, Typography } from "@mui/material";
import { useEffect, useState } from "react";

import {
  clampAvgMonthly,
  useAvgMonthly,
  useSetAvgMonthly,
} from "../../atoms/state";
import { NumberField } from "../../components/NumberField";
import { Section } from "../../components/Section";
import {
  AVG_MONTHLY_MAX_GB,
  AVG_MONTHLY_MIN_GB,
  AVG_SLIDER_MAX_GB,
} from "../../consts/model";
import { annualOf, dailyOf } from "../../domain/conversions";
import { formatF2, roundForInput } from "../../utils/format";
import { CustomToppings } from "./CustomToppings";
import { PrimeSettings } from "./PrimeSettings";

/** 入力が止まってから計算に反映するまでの時間。 */
const COMMIT_DELAY_MS = 120;

const formatAvgInput = (value: number) => roundForInput(value, 2);

export const UsageInput = () => {
  const committed = useAvgMonthly();
  const setAvgMonthly = useSetAvgMonthly();
  const [draft, setDraft] = useState(committed);

  useEffect(() => {
    const timer = setTimeout(() => setAvgMonthly(draft), COMMIT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, setAvgMonthly]);

  return (
    <Section no="01" title="入力" sub="変えると再計算します">
      <Paper variant="outlined" sx={{ p: 2.25, borderRadius: 3.5 }}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
            gap: 3,
          }}
        >
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
              月平均の使用量
            </Typography>
            <Typography
              sx={{ fontSize: 12.5, color: "text.secondary", mb: 1.5 }}
            >
              1年を通じて一定のペースで使うと仮定します。月平均は入力の単位で、
              判定は1日あたりのペース（月平均 ÷ 30）で行います。
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
              <NumberField
                label="月平均"
                value={draft}
                format={formatAvgInput}
                onCommit={(value) => setDraft(clampAvgMonthly(value))}
                unit="GB/月"
                step={0.01}
                min={AVG_MONTHLY_MIN_GB}
                max={AVG_MONTHLY_MAX_GB}
              />
              <Slider
                aria-label="月平均の使用量（GB/月）"
                value={Math.min(draft, AVG_SLIDER_MAX_GB)}
                min={AVG_MONTHLY_MIN_GB}
                max={AVG_SLIDER_MAX_GB}
                step={0.01}
                onChange={(_event, value) => {
                  if (typeof value === "number") setDraft(value);
                }}
                sx={{ flex: 1 }}
              />
            </Box>
            <Typography sx={{ mt: 1, fontSize: 13, color: "text.secondary" }}>
              年間換算{" "}
              <Box
                component="b"
                sx={{ color: "text.primary", fontFamily: "monospace" }}
              >
                {formatF2(annualOf(draft))} GB
              </Box>
              ／1日あたり{" "}
              <Box
                component="b"
                sx={{ color: "text.primary", fontFamily: "monospace" }}
              >
                {formatF2(dailyOf(draft))} GB
              </Box>
              （月＝30日、年＝365日で換算）
            </Typography>
          </Box>
          <PrimeSettings />
        </Box>
        <CustomToppings />
      </Paper>
    </Section>
  );
};
