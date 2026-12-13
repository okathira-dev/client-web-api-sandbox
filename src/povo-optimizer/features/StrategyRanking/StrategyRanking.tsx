import { Box, Typography } from "@mui/material";

import { useSteadyResults } from "../../atoms/state";
import { RankList, RankRow } from "../../components/RankRow";
import { Section } from "../../components/Section";
import { RANKING_LIMIT } from "../../consts/model";
import { monthlyCostOf } from "../../domain/conversions";
import { formatF1, formatYen } from "../../utils/format";

export const StrategyRanking = () => {
  const results = useSteadyResults();
  const winner = results[0];
  if (!winner) return null;

  return (
    <Section
      no="04"
      title="全戦略ランキング"
      sub="一定ペースで使い続けたときの年コスト順"
    >
      <RankList>
        {results.slice(0, RANKING_LIMIT).map((evaluation, i) => (
          <RankRow
            key={evaluation.key}
            position={i + 1}
            highlighted={i === 0}
            name={evaluation.label}
            detail={`購入 ${formatF1(evaluation.buysPerYear)} 回/年・購入量 ${formatF1(evaluation.boughtGbPerYear)} GB・失効 ${formatF1(evaluation.wasteGbPerYear)} GB`}
            price={`${formatYen(evaluation.annualCost)} 円`}
            priceSub={`30日あたり ${formatYen(monthlyCostOf(evaluation.annualCost))} 円`}
            note={
              i === 0
                ? "この条件での最適解"
                : `最適より +${formatYen(evaluation.annualCost - winner.annualCost)} 円/年`
            }
          />
        ))}
      </RankList>
      <Box
        component="ul"
        sx={{
          mt: 1.5,
          fontSize: 13,
          color: "text.secondary",
          pl: 2.5,
          "& li": { mb: 0.5 },
        }}
      >
        <li>
          <b>繰り返し購入</b>
          ：同じトッピングを、尽きるか期限切れになった時点で買い直します。
        </li>
        <li>
          <b>年1回 ＋ 不足分</b>
          ：有効期間365日のトッピングを365日ごとに買い、足りない分だけ別のトッピングを
          その都度買います。不足分のトッピングは全候補を比べて最安のものを選びます。
        </li>
        <li>
          <b>プライム付きトッピングを年1回</b>
          ：プライム付きは購入日から365日経過するまで再購入できないため、
          年1回のベースとしてだけ使い、足りない分は通常のトッピングで補います。
        </li>
        <li>
          <b>サブスクを継続</b>
          ：毎月（暦月）自動購入し、データは次回の自動購入日の前日まで使えます。
          月の使用量が容量を超える月は不足分を補います。
        </li>
      </Box>
      <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
        短期トッピング同士の併用や、90日・180日のトッピングを定期的に買う組み合わせは対象外です。
        同額のときは購入回数が少ない方、次に購入量が多い方を上位にし、それでも並ぶときはカタログ順で決めます。
      </Typography>
    </Section>
  );
};
