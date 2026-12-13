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
import { isUnlimited } from "../../domain/strategies";
import type { Evaluation } from "../../domain/types";
import { formatF1, formatYen } from "../../utils/format";

/** ベースか買い足しに使い放題を使う買い方か。 */
const usesUnlimited = (evaluation: Evaluation): boolean =>
  (evaluation.base !== null && isUnlimited(evaluation.base)) ||
  (evaluation.fillUsed &&
    evaluation.fill !== null &&
    isUnlimited(evaluation.fill));

/** 画面には出さず、スクリーンリーダーにだけ読ませる。 */
const visuallyHidden = {
  position: "absolute",
  // sx の数値 1 は 100% と解釈されるため、px で指定する。
  width: "1px",
  height: "1px",
  m: "-1px",
  p: 0,
  border: 0,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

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
  const unlimited = usesUnlimited(winner);

  const sentences: string[] = [];
  if (second) {
    const diff = second.annualCost - winner.annualCost;
    sentences.push(
      `2番目に安いのは「${second.label}」で年平均 ${formatYen(second.annualCost)}円。差は年 ${formatYen(diff)}円（30日あたり ${formatYen(monthlyCostOf(diff))}円）です。`,
    );
  }
  if (unlimited && winner.boughtGbPerYear === 0) {
    sentences.push("使い放題なので、容量の期限切れはありません。");
  } else if (winner.wasteGbPerYear > 0.05) {
    sentences.push(
      `この買い方では年 ${formatF1(winner.wasteGbPerYear)} GB が使い切れずに期限切れになります（買う量 ${formatF1(winner.boughtGbPerYear)} GB${unlimited ? "（使い放題を除く）" : ""}、使う量 ${formatF1(annual)} GB）。`,
    );
  } else {
    sentences.push("期限切れはほぼなく、買った容量をほぼ使い切れます。");
  }
  if (winner.kind === "repeat" && winner.fill) {
    sentences.push(
      `1回買うと ${formatF1(coverageDaysOf(winner.fill, dailyOf(avg)))} 日もちます（買った日から、使い切るか期限が切れるまで）。`,
    );
  }

  return (
    <Section no="02" title="結論：いちばん安い買い方">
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
          長く続けたときの年平均がいちばん安い買い方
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
              円/年（年平均）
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
        {normalWinnerBaseline ? (
          <Typography
            sx={{ mt: 1.25, fontSize: 13.5, color: "text.secondary" }}
          >
            年平均は、この買い方を長く続けたときの1年あたりの支払額です。計算を始める日（
            {horizonStart}）からの1年の支払額は{" "}
            <Box component="b" sx={{ color: "text.primary" }}>
              {formatYen(normalWinnerBaseline.annualCost)}円
            </Box>
            （{normalWinnerBaseline.buysPerYear}
            回購入）で、買う日のずれによって年ごとに前後します。
          </Typography>
        ) : null}
        <Box sx={{ mt: 2 }}>
          <StatGrid>
            <StatTile
              label="買う回数"
              value={formatF1(winner.buysPerYear)}
              unit="回/年"
            />
            {unlimited && winner.boughtGbPerYear === 0 ? (
              <StatTile label="買う量" value="使い放題" />
            ) : (
              <StatTile
                label={unlimited ? "買う量（使い放題を除く）" : "買う量"}
                value={formatF1(winner.boughtGbPerYear)}
                unit="GB/年"
              />
            )}
            <StatTile
              label="期限切れ"
              value={formatF1(winner.wasteGbPerYear)}
              unit="GB/年"
            />
            <StatTile
              label="使う1GBあたり"
              value={formatYen(winner.annualCost / Math.max(annual, 0.001))}
              unit="円/GB"
            />
          </StatGrid>
        </Box>
        <Typography sx={{ mt: 1.75, fontSize: 14.5 }}>
          {sentences.join(" ")}
        </Typography>
        {/* 入力を変えたとき、結論の変化をスクリーンリーダーに伝える。 */}
        <Box role="status" sx={visuallyHidden}>
          {`いちばん安い買い方：${winner.label}、年平均 ${formatYen(winner.annualCost)}円`}
        </Box>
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
            プライムの年会費も含めて比べると：データだけの最安（
            {comparison.dataOnly.label}）＋プライム単独{" "}
            {formatYen(PRIME_STANDALONE_ANNUAL_JPY)}円 ＝ 年平均{" "}
            <b>{formatYen(comparison.dataOnlyPlusPrime)}円</b>
            。プライム込みでいちばん安いのは「
            {comparison.withPrime.label}」で年平均{" "}
            <b>{formatYen(comparison.withPrime.annualCost)}円</b>。
            {comparison.withPrime.groupKey !== comparison.dataOnly.groupKey ||
            comparison.withPrime.prime === "bundle"
              ? "プライムが必要かどうかで、データ側の最適な買い方も変わります。"
              : "プライム込みでも、データ側の買い方は変わりません。"}
            {primeRequired ? "" : "（いまはプライム不要として計算しています）"}
          </Typography>
        ) : null}
      </Paper>
    </Section>
  );
};
