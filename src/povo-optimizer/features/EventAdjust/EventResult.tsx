import { Box, LinearProgress, Typography } from "@mui/material";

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
import { verdictOf } from "./functions";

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
  // イベントがないときは、集計のタイルや順位表を出さない（結論と同じ内容になるため）。
  if (eventCount === 0) return null;
  if (!verdict || !best) {
    return (
      <Typography sx={{ mt: 2, fontSize: 14.5 }}>
        計算する1年間（計算を始める日から365日間）に入るイベントがありません。計算を始める日とイベントの日付を確認してください。
      </Typography>
    );
  }

  const pending = analysis.comboStatus === "pending";
  const failed = analysis.comboStatus === "failed";

  return (
    <Box sx={{ mt: 2.5 }}>
      <Typography
        component="h3"
        sx={{ fontWeight: 900, fontSize: 15.5, mb: 1 }}
      >
        イベントを入れた1年間（計算を始める日から365日）
      </Typography>
      <StatGrid>
        <StatTile
          label="この1年の使用量"
          value={formatF1(built.totalGb)}
          unit="GB"
        />
        <StatTile
          label="月平均にすると"
          value={formatF2(monthlyOfAnnual(built.totalGb))}
          unit="GB/月"
        />
        <StatTile
          label="1日平均"
          value={formatF2(built.totalGb / 365)}
          unit="GB/日"
        />
        <StatTile
          label="イベントなしとの差"
          value={formatSigned(built.deltaGb, formatF1)}
          unit="GB/年"
        />
      </StatGrid>
      <Typography sx={{ mt: 1.75, fontSize: 15, fontWeight: 700 }}>
        {verdict.headline}
      </Typography>
      {verdict.points.length > 0 ? (
        <Box
          component="ul"
          sx={{
            mt: 0.75,
            mb: 0,
            pl: 2.5,
            fontSize: 14,
            "& li": { mb: 0.5, overflowWrap: "anywhere" },
          }}
        >
          {verdict.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </Box>
      ) : null}
      <Box role="status" aria-live="polite" sx={{ mt: 1.5 }}>
        {pending ? (
          <>
            <Typography sx={{ fontSize: 14, color: "text.secondary" }}>
              イベント分を別に買う組み合わせを計算しています…
            </Typography>
            <LinearProgress aria-hidden sx={{ mt: 0.75 }} />
          </>
        ) : null}
      </Box>
      <Box sx={{ mt: 1.5 }}>
        <RankList label="イベントを入れた1年の買い方の順位">
          {rows.map((row, i) => {
            const cost = rowCost(row);
            const note =
              i === 0
                ? pending
                  ? "いまの最安（イベント分を別に買う案を計算中）"
                  : failed
                    ? "イベント分を別に買う案を除いた最安"
                    : "この1年の最安"
                : `1位より ${formatYen(Math.round(cost) - Math.round(rowCost(best)))} 円高い`;
            if (row.kind === "combo") {
              const c = row.combo;
              return (
                <RankRow
                  key="combo"
                  position={i + 1}
                  highlighted={i === 0}
                  name={`${c.base.label} ＋ イベント分は別に購入`}
                  detail={`ふだんの分 ${formatYen(c.cost - c.dedicatedCost)}円 ＋ イベント分 ${formatYen(c.dedicatedCost)}円`}
                  price={`${formatYen(cost)} 円`}
                  priceSub="イベント分を含む"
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
                detail={`買う回数 ${formatF1(e.buysPerYear)} 回・期限切れ ${formatF1(e.wasteGbPerYear)} GB`}
                price={`${formatYen(cost)} 円`}
                priceSub={
                  row.normalCost === null
                    ? ""
                    : `イベントなしなら ${formatYen(row.normalCost)} 円`
                }
                note={note}
              />
            );
          })}
        </RankList>
      </Box>
      <Typography sx={{ mt: 1.5, fontSize: 14, color: "text.secondary" }}>
        ここでの金額は、計算を始める日から365日間に実際に払う額です（残りがなくなった時点で1回ずつ買い、有効期間は買った時刻から数え、
        毎月自動で買うものは毎月の更新日に買うとして計算）。「イベントなしなら」は、同じ買い方をイベントなしで使った場合の額です。
        結論とランキングの年平均は長く続けたときの1年あたりなので、ここでの額とは少しずれることがあります。
        イベントの日だけ使い放題や別のトッピングを足す案も自動で計算し、安ければ同じ順位表に入れます。
      </Typography>
    </Box>
  );
};
