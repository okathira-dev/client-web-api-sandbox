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
      title="買い方のランキング"
      sub="同じペースで長く続けたときの年平均が安い順"
    >
      <RankList label="買い方のランキング（年平均が安い順）">
        {results.slice(0, RANKING_LIMIT).map((evaluation, i) => (
          <RankRow
            key={evaluation.key}
            position={i + 1}
            highlighted={i === 0}
            name={evaluation.label}
            detail={`買う回数 ${formatF1(evaluation.buysPerYear)} 回/年・買う量 ${formatF1(evaluation.boughtGbPerYear)} GB・期限切れ ${formatF1(evaluation.wasteGbPerYear)} GB`}
            price={`年平均 ${formatYen(evaluation.annualCost)} 円`}
            priceSub={`30日あたり ${formatYen(monthlyCostOf(evaluation.annualCost))} 円`}
            note={
              i === 0
                ? "いちばん安い"
                : `1位より年 ${formatYen(evaluation.annualCost - winner.annualCost)} 円高い`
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
          <b>同じものを買い直す</b>
          ：同じトッピングを、使い切るか期限が切れたときに買い直します。
        </li>
        <li>
          <b>年1回 ＋ 買い足し</b>
          ：有効期間365日のトッピングを365日ごとに買い、足りなくなったら別のトッピングを
          その都度買い足します。買い足すトッピングは、すべての候補を比べていちばん安いものを選びます。
        </li>
        <li>
          <b>プライム付きトッピングを年1回</b>
          ：プライム付きは買った日から365日たつまで買い直せないため、
          年1回だけ買い、足りない分は通常のトッピングで買い足します。
        </li>
        <li>
          <b>毎月自動で買う（サブスク）</b>
          ：毎月同じ日に自動で買い、データは次の自動購入日の前日まで使えます。
          その月に足りなくなったら買い足します。
        </li>
      </Box>
      <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
        短期のトッピングを2種類以上組み合わせる買い方や、90日・180日のトッピングを決まった間隔で買う買い方は比べていません。
        同じ金額のときは買う回数が少ない方、次に買う量が多い方を上にし、それでも同じなら一覧の順に並べます。
      </Typography>
    </Section>
  );
};
