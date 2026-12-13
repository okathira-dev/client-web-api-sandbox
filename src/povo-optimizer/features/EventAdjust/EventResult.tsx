import { Box, Typography } from "@mui/material";

import { RankList, RankRow } from "../../components/RankRow";
import { StatGrid, StatTile } from "../../components/StatTile";
import { monthlyOfAnnual } from "../../domain/conversions";
import { type EventAnalysis, rowCost } from "../../domain/eventAnalysis";
import {
  formatF1,
  formatF2,
  formatSigned,
  formatYen,
} from "../../utils/format";
import { describeMethod, verdictOf } from "./functions";

type EventResultProps = {
  analysis: EventAnalysis;
  eventCount: number;
  horizonStart: string;
};

/** 集計期間に1日でも入るイベントの名前。なければ null。 */
const coveredEventNamesOf = (analysis: EventAnalysis): string | null => {
  const names = analysis.built.applied
    .filter(({ coverage }) => coverage.coveredDays > 0)
    .map(({ event }) => event.label.trim() || "イベント");
  return names.length > 0 ? names.join("、") : null;
};

export const EventResult = ({
  analysis,
  eventCount,
  horizonStart,
}: EventResultProps) => {
  const { built, rows } = analysis;
  const best = rows[0];
  const eventNames = coveredEventNamesOf(analysis);
  const verdict =
    eventNames === null ? null : verdictOf(analysis, eventNames, horizonStart);
  const idleMessage =
    eventCount === 0
      ? "イベントがないため通常ペースのままです。イベントを足すと、調整後の年間総量・実効の平均と、その1年間での最適な買い方をここで判定します。"
      : "集計期間（開始日から365日間）に入るイベントがないため、通常ペースのままです。開始日とイベントの日付を確認してください。";

  return (
    <Box sx={{ mt: 2.5 }}>
      <Typography
        component="h3"
        sx={{ fontWeight: 900, fontSize: 15.5, mb: 1 }}
      >
        イベントを反映した1年間（開始日から365日）
      </Typography>
      <StatGrid>
        <StatTile
          label="調整後の年間総量"
          value={formatF1(built.totalGb)}
          unit="GB"
        />
        <StatTile
          label="実効の月平均"
          value={formatF2(monthlyOfAnnual(built.totalGb))}
          unit="GB/月"
        />
        <StatTile
          label="実効の日平均"
          value={formatF2(built.totalGb / 365)}
          unit="GB/日"
        />
        <StatTile
          label="通常ペースからの増減"
          value={formatSigned(built.deltaGb, formatF1)}
          unit="GB/年"
        />
      </StatGrid>
      <Typography sx={{ mt: 1.5, fontSize: 14.5 }}>
        {verdict ?? idleMessage}
      </Typography>
      {eventNames !== null && best ? (
        <Box sx={{ mt: 1.5 }}>
          <RankList>
            {rows.map((row, i) => {
              const cost = rowCost(row);
              const note =
                i === 0
                  ? row.kind === "combo"
                    ? "イベント込みの1年間での最安（突発専用プラン併用）"
                    : "イベント込みの1年間での最安"
                  : `最安より +${formatYen(cost - rowCost(best))} 円`;
              if (row.kind === "combo") {
                const c = row.combo;
                return (
                  <RankRow
                    key="combo"
                    position={i + 1}
                    highlighted={i === 0}
                    name={`${c.base.label} ＋ 突発専用プラン（自動判定）`}
                    detail={`通常の買い方 ${formatYen(c.cost - c.dedicatedCost)}円 ＋ 専用 ${formatYen(c.dedicatedCost)}円・${c.methods.map((m) => describeMethod(m, horizonStart)).join("／")}`}
                    price={`${formatYen(cost)} 円`}
                    priceSub="専用プラン込みの実額"
                    note={note}
                  />
                );
              }
              const e = row.evaluation;
              return (
                <RankRow
                  key={e.key}
                  position={i + 1}
                  highlighted={i === 0}
                  name={e.label}
                  detail={`購入 ${formatF1(e.buysPerYear)} 回・失効 ${formatF1(e.wasteGbPerYear)} GB（イベント込みの365日）`}
                  price={`${formatYen(cost)} 円`}
                  priceSub={
                    row.normalCost === null
                      ? ""
                      : `通常ペースなら ${formatYen(row.normalCost)} 円`
                  }
                  note={note}
                />
              );
            })}
          </RankList>
        </Box>
      ) : null}
      <Typography sx={{ mt: 1.5, fontSize: 12.5, color: "text.secondary" }}>
        ここでの金額は、開始日から365日間を残量ゼロから回した実額です（購入は残量が尽きた時点で整数回、
        有効期間は購入時から数え、サブスクは暦月の更新日に配信）。「通常ペースなら」は同じ買い方をイベントなしで
        回した実額です。03〜06節の年コストは長く使い続けたときの1年あたりの平均なので、絶対額が少しずれることがあります。
        跳ねた日・期間だけを使い放題や専用トッピングで逃がす併用案も自動で計算し、通常の買い方で吸収するより
        安ければ同じ順位表に入れます。
      </Typography>
    </Box>
  );
};
