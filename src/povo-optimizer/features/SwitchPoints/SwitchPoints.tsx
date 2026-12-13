import { Box, Paper, Typography } from "@mui/material";
import type { ReactNode } from "react";

import { useAvgMonthly, useTolerance } from "../../atoms/state";
import { Section } from "../../components/Section";
import { AVG_MONTHLY_MAX_GB, AVG_MONTHLY_MIN_GB } from "../../consts/model";
import type { CapacitySlack } from "../../domain/tolerance";
import { formatF1, formatF2, formatYen } from "../../utils/format";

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
    <Typography
      component="div"
      sx={{ fontSize: 13.5, color: "text.secondary" }}
    >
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
            ? `年1回のトッピングの容量 ${slack.capacityGb} GB に対して、年間使用量は ${formatF1(slack.usageGb)} GB。年間の総量が容量に収まる限り、使い方の偏りはほぼ吸収できます（期限が1年あるため、短期間に集中しても失効しません）。`
            : slack.repeat
              ? `年間使用量 ${formatF1(slack.usageGb)} GB が容量 ${slack.capacityGb} GB を超えているため、使い切るたびに365日を待たずに買い直しています（年 ${formatF1(slack.usageGb / slack.capacityGb)} 回）。`
              : `年間使用量 ${formatF1(slack.usageGb)} GB が容量 ${slack.capacityGb} GB を超えているため、不足分を補充しています。`,
      };
    case "perBucket":
      return {
        value: formatF2(slack.lostPerBuyGb),
        unit: "GB/回 が失効",
        text: `1回の購入は「${slack.capacityGb} GB を購入時から ${slack.validityDays} 日間」のバケットです。今のペースでは1回あたり ${formatF2(slack.usablePerBuyGb)} GB しか使えず、残りは失効します。購入日は残量が尽きた時点でずれていくため、暦月ではなく「購入日から ${slack.validityDays} 日間の窓」で見ます。その窓の中で ${slack.capacityGb} GB を超えて使うと、窓の途中でもう1回の購入が必要になります。`,
      };
    case "monthly":
      return {
        value: formatF2(slack.slackGb),
        unit: "GB/月",
        text:
          slack.slackGb >= 0
            ? `毎月の容量 ${slack.capacityGb} GB に対して、開始日から1年の配信で最も長い ${slack.longestDays}日間の使用量は ${formatF2(slack.longestUsageGb)} GB。どの回も容量に収まるため補充は不要です。`
            : `開始日から1年の配信で最も長い ${slack.longestDays}日間の使用量 ${formatF2(slack.longestUsageGb)} GB が毎月の容量 ${slack.capacityGb} GB を超えるため、その回は不足分を補充します。配信の間隔は28〜31日で、29〜31日に始めた場合の初回は最大34日です。`,
      };
    case "unlimited":
      return {
        value: "—",
        text: "使い放題には容量の上限がありません。",
      };
  }
};

export const SwitchPoints = () => {
  const avg = useAvgMonthly();
  const tolerance = useTolerance();
  if (!tolerance) return null;
  const { winner, switchPoints, headroom, capacity } = tolerance;
  const { upper, lower } = switchPoints;
  const cap = capacityText(capacity);

  return (
    <Section
      no="05"
      title="最適が切り替わる目安"
      sub="月平均・追加購入・容量の余裕（突発的な跳ねは02節で判定します）"
    >
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
          gap: 1.5,
        }}
      >
        <Tile
          title="この買い方が最適のままの月平均"
          value={`${formatF2(lower?.limitGb ?? AVG_MONTHLY_MIN_GB)}〜${upper ? formatF2(upper.limitGb) : `${AVG_MONTHLY_MAX_GB}+`}`}
          unit="GB/月"
        >
          {upper ? (
            <Box component="p" sx={{ m: 0 }}>
              月平均が <b>{formatF2(upper.limitGb)} GB</b> を超えると「
              {upper.next.label}」に切り替わります。 現在（{formatF2(avg)}{" "}
              GB）からの余裕は <b>+{formatF2(upper.limitGb - avg)} GB/月</b>{" "}
              です。
            </Box>
          ) : (
            <Box component="p" sx={{ m: 0 }}>
              入力の上限（月平均 {AVG_MONTHLY_MAX_GB}{" "}
              GB）まで、同じ買い方が最適のままです。
            </Box>
          )}
          {lower ? (
            <Box component="p" sx={{ mt: 0.75, mb: 0 }}>
              下は <b>{formatF2(lower.limitGb)} GB</b> を下回ると「
              {lower.next.label}」に切り替わります。
            </Box>
          ) : null}
          <Box component="p" sx={{ mt: 0.75, mb: 0 }}>
            買い方の系統（ベースと、不足分を補充するかどうか）が変わる点です。補充するトッピングの種類は
            範囲の中でも変わることがあります。
          </Box>
        </Tile>
        <Tile
          title="追加購入の余裕"
          value={
            headroom
              ? headroom.kind === "count"
                ? String(headroom.count)
                : formatYen(headroom.diff)
              : "—"
          }
          unit={
            headroom
              ? headroom.kind === "count"
                ? "回/年"
                : "円/年まで"
              : undefined
          }
        >
          {headroom ? (
            headroom.kind === "count" ? (
              <>
                使用が集中して購入が前倒しになり、最適の買い方で使うトッピング（単価{" "}
                <b>{formatYen(headroom.unitPrice)}円</b>
                ）を追加で買うことになっても、年 <b>{headroom.count}回</b>{" "}
                までは次点より安いままです（次点との差は年{" "}
                {formatYen(headroom.diff)}円）。
              </>
            ) : (
              <>
                今の使い方では
                {winner.base?.period.kind === "monthly" ? "毎月" : "年1回"}
                の容量に収まり、追加購入は起きません。使用が増えて不足分を買うことになっても、
                その代金が年 <b>{formatYen(headroom.diff)}円</b>
                （次点との差）に収まるうちは次点より安いままです。
              </>
            )
          ) : (
            "比較できる次点がありません。"
          )}
        </Tile>
        <Tile title="容量の余裕" value={cap.value} unit={cap.unit}>
          {cap.text}
        </Tile>
      </Box>
    </Section>
  );
};
