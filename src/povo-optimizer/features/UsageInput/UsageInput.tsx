import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Divider,
  Paper,
  Slider,
  TextField,
  Typography,
} from "@mui/material";
import { type ReactNode, useEffect, useState } from "react";

import {
  useAvgMonthly,
  useCustomToppings,
  useHorizonStart,
  usePrimeRequired,
  useSetAvgMonthly,
  useSetHorizonStart,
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

const AVG_RANGE_TEXT = `${AVG_MONTHLY_MIN_GB}〜${AVG_MONTHLY_MAX_GB}GB`;

const AvgMonthlyInput = () => {
  const committed = useAvgMonthly();
  const setAvgMonthly = useSetAvgMonthly();
  const [draft, setDraft] = useState(committed);

  useEffect(() => {
    const timer = setTimeout(() => setAvgMonthly(draft), COMMIT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, setAvgMonthly]);

  return (
    <Box>
      <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
        月平均の使用量
      </Typography>
      <Typography sx={{ fontSize: 14, color: "text.secondary", mb: 1.5 }}>
        毎日同じペースで使うとして計算します（1日あたり＝月平均 ÷ 30）。
      </Typography>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          columnGap: 2.5,
        }}
      >
        <Box sx={{ width: 190 }}>
          <NumberField
            label="月平均の使用量"
            value={draft}
            format={formatAvgInput}
            onCommit={setDraft}
            unit="GB/月"
            min={AVG_MONTHLY_MIN_GB}
            max={AVG_MONTHLY_MAX_GB}
            maxDecimals={2}
            rangeText={AVG_RANGE_TEXT}
            fullWidth
          />
        </Box>
        <Slider
          aria-label="月平均の使用量（GB/月）"
          value={Math.min(draft, AVG_SLIDER_MAX_GB)}
          min={AVG_MONTHLY_MIN_GB}
          max={AVG_SLIDER_MAX_GB}
          step={0.01}
          onChange={(_event, value) => {
            if (typeof value === "number") setDraft(value);
          }}
          sx={{
            flex: 1,
            minWidth: 180,
            mt: 0.5,
            // 指で操作しやすいよう、つまみを24px以上にする。
            "& .MuiSlider-thumb": { width: 24, height: 24 },
          }}
        />
      </Box>
      <Typography sx={{ mt: 0.5, fontSize: 13, color: "text.secondary" }}>
        年間{" "}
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
        （スライダーは{AVG_SLIDER_MAX_GB}GBまで。それより多い量は数値で入力）
      </Typography>
    </Box>
  );
};

const HorizonStartInput = () => {
  const horizonStart = useHorizonStart();
  const setHorizonStart = useSetHorizonStart();

  return (
    <Box>
      <TextField
        size="small"
        type="date"
        label="計算を始める日"
        value={horizonStart}
        onChange={(e) => setHorizonStart(e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ width: 190 }}
      />
      <Typography sx={{ fontSize: 14, color: "text.secondary", mt: 0.75 }}>
        この日から365日間の支払いを数えます。毎月自動で買うトッピングは、この日に始めて毎月同じ日に更新されるとして数えます。
      </Typography>
    </Box>
  );
};

/** 任意の設定をたたんでおく欄。 */
const OptionalSection = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <Accordion
    disableGutters
    variant="outlined"
    sx={{ borderRadius: 2.5, "&::before": { display: "none" } }}
  >
    <AccordionSummary
      expandIcon={
        <Box component="span" aria-hidden sx={{ fontSize: 13 }}>
          ▼
        </Box>
      }
    >
      {/* Accordion が見出し（h3）で包むので、ここは span にする。 */}
      <Typography component="span" sx={{ fontWeight: 700, fontSize: 14 }}>
        {title}
      </Typography>
    </AccordionSummary>
    <AccordionDetails>{children}</AccordionDetails>
  </Accordion>
);

export const UsageInput = () => {
  const customCount = useCustomToppings().length;
  const primeRequired = usePrimeRequired();

  return (
    <Section no="01" title="入力" sub="変えるとすぐ再計算します">
      <Paper variant="outlined" sx={{ p: 2.25, borderRadius: 3.5 }}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
            gap: 3,
          }}
        >
          <AvgMonthlyInput />
          <HorizonStartInput />
        </Box>
        <Divider sx={{ my: 2.5 }} />
        <Box sx={{ display: "grid", gap: 1.5 }}>
          <OptionalSection
            title={`トッピングを追加する（期間限定など・任意）${customCount > 0 ? `：${customCount}件追加済み` : ""}`}
          >
            <CustomToppings />
          </OptionalSection>
          <OptionalSection
            title={`Amazonプライムも必要な場合（任意）${primeRequired ? "：必要として計算中" : ""}`}
          >
            <PrimeSettings />
          </OptionalSection>
        </Box>
      </Paper>
    </Section>
  );
};
