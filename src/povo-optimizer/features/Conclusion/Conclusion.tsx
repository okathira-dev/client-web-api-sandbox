import { Box, Paper, Typography } from "@mui/material";

import {
  useAvgMonthly,
  useEventAnalysis,
  useHorizonStart,
  usePrimeComparison,
  usePrimeRequired,
  useSteadyResults,
} from "../../atoms/state";
import { Section } from "../../components/Section";
import { StatGrid, StatTile } from "../../components/StatTile";
import { PRIME_STANDALONE_ANNUAL_JPY } from "../../consts/catalog";
import { annualOf, dailyOf, monthlyCostOf } from "../../domain/conversions";
import { coverageDaysOf } from "../../domain/steady";
import { formatF1, formatYen } from "../../utils/format";

export const Conclusion = () => {
  const avg = useAvgMonthly();
  const results = useSteadyResults();
  const comparison = usePrimeComparison();
  const primeRequired = usePrimeRequired();
  const horizonStart = useHorizonStart();
  const { normalWinnerBaseline } = useEventAnalysis();
  const [winner, second] = results;
  if (!winner) return null;
  const annual = annualOf(avg);

  const sentences: string[] = [];
  if (second) {
    const diff = second.annualCost - winner.annualCost;
    sentences.push(
      `次点は「${second.label}」で年 ${formatYen(second.annualCost)}円。差は年 ${formatYen(diff)}円（30日あたり ${formatYen(monthlyCostOf(diff))}円）です。`,
    );
  }
  sentences.push(
    winner.wasteGbPerYear > 0.05
      ? `この買い方では年 ${formatF1(winner.wasteGbPerYear)} GB が期限切れで失効します（購入量 ${formatF1(winner.boughtGbPerYear)} GB に対し使用量 ${formatF1(annual)} GB）。`
      : "失効はほぼなく、買った容量をほぼ使い切れます。",
  );
  if (winner.kind === "repeat" && winner.fill) {
    sentences.push(
      `1回の購入は ${formatF1(coverageDaysOf(winner.fill, dailyOf(avg)))} 日持ちます（購入日から、尽きるか期限切れになるまで）。`,
    );
  }
  if (normalWinnerBaseline) {
    sentences.push(
      `開始日（${horizonStart}）から365日間をそのまま回した初年度の実額は ${formatYen(normalWinnerBaseline.annualCost)}円（購入 ${normalWinnerBaseline.buysPerYear} 回）です。年コストは長く使い続けたときの1年あたりの平均で、購入日のずれによって年ごとの実額は前後します。`,
    );
  }

  return (
    <Section no="03" title="結論：最適プラン">
      <Paper
        variant="outlined"
        sx={{
          p: 2.75,
          borderRadius: 4,
          borderWidth: 2,
          borderColor: "primary.main",
        }}
      >
        <Typography
          sx={{
            fontSize: 13,
            fontWeight: 700,
            color: "primary.main",
            letterSpacing: ".06em",
          }}
        >
          この条件での最適（長く使い続けたときの年コストが最小）
        </Typography>
        <Typography
          sx={{
            fontSize: "clamp(21px, 4.4vw, 30px)",
            fontWeight: 900,
            lineHeight: 1.3,
            mt: 0.5,
          }}
        >
          {winner.label}
        </Typography>
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "baseline",
            columnGap: 2,
            rowGap: 0.75,
            mt: 1.25,
          }}
        >
          <Typography
            sx={{
              fontFamily: "monospace",
              fontSize: "clamp(30px, 6vw, 44px)",
              fontWeight: 600,
              lineHeight: 1,
            }}
          >
            {formatYen(winner.annualCost)}
            <Box
              component="span"
              sx={{ fontSize: 15, color: "text.secondary", ml: 0.5 }}
            >
              円/年
            </Box>
          </Typography>
          <Typography sx={{ fontSize: 16, color: "text.secondary" }}>
            30日あたり{" "}
            <Box
              component="b"
              sx={{ color: "text.primary", fontFamily: "monospace" }}
            >
              {formatYen(monthlyCostOf(winner.annualCost))}
            </Box>{" "}
            円
          </Typography>
        </Box>
        <Box sx={{ mt: 2 }}>
          <StatGrid>
            <StatTile
              label="購入回数"
              value={formatF1(winner.buysPerYear)}
              unit="回/年"
            />
            <StatTile
              label="購入量"
              value={formatF1(winner.boughtGbPerYear)}
              unit="GB/年"
            />
            <StatTile
              label="失効"
              value={formatF1(winner.wasteGbPerYear)}
              unit="GB/年"
            />
            <StatTile
              label="使用1GBあたり"
              value={formatYen(winner.annualCost / Math.max(annual, 0.001))}
              unit="円/GB"
            />
          </StatGrid>
        </Box>
        <Typography sx={{ mt: 1.75, fontSize: 14.5 }}>
          {sentences.join(" ")}
        </Typography>
        {comparison ? (
          <Typography
            sx={{
              mt: 1.25,
              bgcolor: "action.selected",
              borderRadius: 2.5,
              px: 1.75,
              py: 1.25,
              fontSize: 13.5,
            }}
          >
            プライム込みで比べると：データ最安（{comparison.dataOnly.label}
            ）＋プライム単独 {formatYen(PRIME_STANDALONE_ANNUAL_JPY)}円 ＝ 年{" "}
            <b>{formatYen(comparison.dataOnlyPlusPrime)}円</b>
            。プライム込みの最適は「
            {comparison.withPrime.label}」で年{" "}
            <b>{formatYen(comparison.withPrime.annualCost)}円</b>。
            {comparison.withPrime.groupKey !== comparison.dataOnly.groupKey ||
            comparison.withPrime.prime === "bundle"
              ? "プライムが必要かどうかで、データ側の最適な買い方も変わります。"
              : "プライム込みでも、データ側の買い方は変わりません。"}
            {primeRequired
              ? ""
              : "（いまはプライム不要として最適化しています）"}
          </Typography>
        ) : null}
      </Paper>
    </Section>
  );
};
