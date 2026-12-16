import { Box, Paper, Typography } from "@mui/material";
import type { ReactNode } from "react";

import {
  useAvgMonthly,
  useTolerance,
  useWinnerTableUnavailable,
} from "../../atoms/state";
import { Section } from "../../components/Section";
import { WinnerTableNote } from "../../components/WinnerTableNote";
import { AVG_MONTHLY_MAX_GB, AVG_MONTHLY_MIN_GB } from "../../consts/model";
import type { CapacitySlack, SwitchPoint } from "../../domain/tolerance";
import {
  formatF1,
  formatF2,
  formatStepGb,
  formatYen,
} from "../../utils/format";

const Tile = ({
  title,
  value,
  unit,
  children,
}: {
  title: string;
  value: string;
  unit?: string;
  children: ReactNode;
}) => (
  <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
    <Typography sx={{ fontSize: 13, fontWeight: 700, color: "text.secondary" }}>
      {title}
    </Typography>
    <Typography
      sx={{ fontFamily: "monospace", fontSize: 26, fontWeight: 600, my: 0.5 }}
    >
      {value}
      {unit ? (
        <Box
          component="span"
          sx={{ fontSize: 13, color: "text.secondary", ml: 0.5 }}
        >
          {unit}
        </Box>
      ) : null}
    </Typography>
    <Typography component="div" sx={{ fontSize: 14, color: "text.secondary" }}>
      {children}
    </Typography>
  </Paper>
);

const capacityText = (
  slack: CapacitySlack,
): { value: string; unit?: string; text: string } => {
  switch (slack.kind) {
    case "annual":
      return {
        value: formatF1(Math.max(slack.slackGb, 0)),
        unit: "GB/年",
        text:
          slack.slackGb >= 0
            ? `年1回のトッピングの容量 ${slack.capacityGb} GB に対して、1年に使う量は ${formatF1(slack.usageGb)} GB。1年の合計が容量に収まる限り、使う時期が偏っても大丈夫です（有効期間が1年あるため、短い期間にまとめて使っても期限切れになりません）。`
            : slack.repeat
              ? `1年に使う量 ${formatF1(slack.usageGb)} GB が容量 ${slack.capacityGb} GB を超えるため、使い切るたびに365日を待たずに買い直しています（年 ${formatF1(slack.usageGb / slack.capacityGb)} 回）。`
              : `1年に使う量 ${formatF1(slack.usageGb)} GB が容量 ${slack.capacityGb} GB を超えるため、足りない分を買い足しています。`,
      };
    case "perBucket":
      return {
        value: formatF2(slack.lostPerBuyGb),
        unit: "GB/回 が期限切れ",
        text: `1回買うと「${slack.capacityGb} GB を買った日から ${slack.validityDays} 日間」使えます。今のペースでは1回あたり ${formatF2(slack.usablePerBuyGb)} GB しか使えず、残りは期限切れになります。買う日は使い切ったときにずれていくため、暦月ではなく「買った日から ${slack.validityDays} 日間」で見ます。その間に ${slack.capacityGb} GB より多く使うと、期限の前にもう1回買うことになります。`,
      };
    case "monthly":
      return {
        value: formatF2(slack.slackGb),
        unit: "GB/月",
        text:
          slack.slackGb >= 0
            ? `毎月の容量 ${slack.capacityGb} GB に対して、計算を始める日からの1年でいちばん長い月（${slack.longestDays}日間）に使う量は ${formatF2(slack.longestUsageGb)} GB。どの月も容量に収まるため、買い足しは要りません。`
            : `計算を始める日からの1年でいちばん長い月（${slack.longestDays}日間）に使う量 ${formatF2(slack.longestUsageGb)} GB が毎月の容量 ${slack.capacityGb} GB を超えるため、その月は足りない分を買い足します。1か月の長さは28〜31日で、29〜31日に始めた場合の最初の月は最大34日です。`,
      };
    case "unlimited":
      return {
        value: "—",
        text: "使い放題には容量の上限がありません。",
      };
  }
};

const SwitchTile = ({
  avg,
  upper,
  lower,
}: {
  avg: number;
  upper: SwitchPoint | null;
  lower: SwitchPoint | null;
}) => (
  <Tile
    title="この買い方がいちばん安いままの月平均"
    value={`${formatStepGb(lower?.limitGb ?? AVG_MONTHLY_MIN_GB)}〜${upper ? formatStepGb(upper.limitGb) : AVG_MONTHLY_MAX_GB}`}
    unit={upper ? "GB/月" : "GB/月（入力の上限）"}
  >
    {upper ? (
      <Box component="p" sx={{ m: 0 }}>
        月平均が <b>{formatF2(upper.limitGb)} GB</b> を超えると「
        {upper.next.label}」のほうが安くなります。今の {formatF2(avg)} GB
        からあと <b>{formatF2(upper.limitGb - avg)} GB/月</b> の余裕があります。
      </Box>
    ) : (
      <Box component="p" sx={{ m: 0 }}>
        入力の上限（月平均 {AVG_MONTHLY_MAX_GB}{" "}
        GB）まで、同じ買い方がいちばん安いままです。
      </Box>
    )}
    {lower ? (
      <Box component="p" sx={{ mt: 0.75, mb: 0 }}>
        下は <b>{formatF2(lower.limitGb)} GB</b> を下回ると「{lower.next.label}
        」のほうが安くなります。
      </Box>
    ) : null}
    <Box component="p" sx={{ mt: 0.75, mb: 0 }}>
      買い方の型（年1回や毎月に買うものと、買い足しをするかどうか）が変わる点です。買い足すトッピングの種類は、この範囲の中でも変わることがあります。
    </Box>
  </Tile>
);

export const SwitchPoints = () => {
  const avg = useAvgMonthly();
  const tolerance = useTolerance();
  const unavailable = useWinnerTableUnavailable();
  if (!tolerance) return null;
  const { winner, switchPoints, headroom, capacity } = tolerance;
  const cap = capacityText(capacity);

  return (
    <Section
      no="05"
      title="いちばん安い買い方が変わる目安"
      sub="月平均・買い足し・容量の余裕（特定の日に多く使う場合は03で計算できます）"
    >
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
          gap: 1.5,
        }}
      >
        {switchPoints ? (
          <SwitchTile
            avg={avg}
            upper={switchPoints.upper}
            lower={switchPoints.lower}
          />
        ) : unavailable ? (
          <Tile title="この買い方がいちばん安いままの月平均" value="—">
            <WinnerTableNote unavailable={unavailable} what="この目安" />
          </Tile>
        ) : null}
        <Tile
          title="予定外に買い足せる回数"
          value={
            headroom
              ? headroom.kind === "count"
                ? headroom.count > 0
                  ? String(headroom.count)
                  : "余裕なし"
                : formatYen(headroom.diff)
              : "—"
          }
          unit={
            headroom
              ? headroom.kind === "count"
                ? headroom.count > 0
                  ? "回/年まで"
                  : undefined
                : "円/年まで"
              : undefined
          }
        >
          {headroom ? (
            headroom.kind === "count" ? (
              headroom.count > 0 ? (
                <>
                  使う量が一時的に増えて、この買い方のトッピング（1回{" "}
                  <b>{formatYen(headroom.unitPrice)}円</b>
                  ）を予定より多く買っても、年 <b>{headroom.count}回</b>{" "}
                  までは2番目に安い買い方より安いままです（差は年{" "}
                  {formatYen(headroom.diff)}円）。
                </>
              ) : (
                <>
                  予定より1回でも多く買う（1回{" "}
                  <b>{formatYen(headroom.unitPrice)}円</b>
                  ）と、2番目に安い買い方のほうが安くなります（差は年{" "}
                  {formatYen(headroom.diff)}円）。
                </>
              )
            ) : (
              <>
                今の使い方では
                {winner.base?.period.kind === "monthly" ? "毎月" : "年1回"}
                の容量に収まり、買い足しは起きません。使う量が増えて買い足すことになっても、
                その代金が年 <b>{formatYen(headroom.diff)}円</b>
                （2番目に安い買い方との差）に収まるうちは、こちらのほうが安いままです。
              </>
            )
          ) : (
            "比べられる2番目の買い方がありません。"
          )}
        </Tile>
        <Tile title="容量の余裕" value={cap.value} unit={cap.unit}>
          {cap.text}
        </Tile>
      </Box>
    </Section>
  );
};
