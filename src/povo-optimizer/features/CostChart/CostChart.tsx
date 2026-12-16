import { Box, Paper, Typography } from "@mui/material";
import { useId } from "react";

import {
  useAvgMonthly,
  useChartData,
  usePrimeRequired,
  useSteadyResults,
  useWinnerTableUnavailable,
} from "../../atoms/state";
import { WinnerTableNote } from "../../components/WinnerTableNote";
import { CHART_MAX_AVG_GB, CHART_STEP_GB } from "../../consts/model";
import type { ChartSeries } from "../../domain/rangeTable";
import { formatF2, formatStepGb, formatYen } from "../../utils/format";
import { colorOfSeries, dashOfSeries } from "./consts";
import { placeAxisLabels } from "./functions";

const W = 720;
/** 描画領域の上端と下端。下端より下に横軸の目盛り・最安が変わる値・軸の名前を置く。 */
const PAD_TOP = 12;
const PLOT_BOTTOM = 302;
const PAD_LEFT = 62;
const PAD_RIGHT = 12;
const X_TICKS = [0, 10, 20, 30, 40];
const FONT_SIZE = 13;
/** 等幅の数字1文字の幅（目安）と、最安が変わる値の段の高さ・文字の間隔。 */
const DIGIT_WIDTH = FONT_SIZE * 0.62;
const SWITCH_ROW_HEIGHT = 16;
const SWITCH_LABEL_GAP = 4;
/**
 * 狭い画面でもこの幅より縮めない（文字が小さくなりすぎないように）。
 * はみ出す分は横にスクロールする。
 */
const MIN_CHART_WIDTH_PX = 600;

const pathOf = (
  series: ChartSeries,
  x: (v: number) => number,
  y: (v: number) => number,
) =>
  series.points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${x(p.avg).toFixed(1)} ${y(p.cost).toFixed(1)}`,
    )
    .join(" ");

const LegendSwatch = ({ color, dash }: { color: string; dash: string }) => (
  <Box
    component="svg"
    viewBox="0 0 28 6"
    aria-hidden
    sx={{ width: 28, height: 6, flexShrink: 0 }}
  >
    <line
      x1={0}
      x2={28}
      y1={3}
      y2={3}
      stroke={color}
      strokeWidth={2.5}
      strokeDasharray={dash || undefined}
    />
  </Box>
);

export const CostChart = () => {
  const avg = useAvgMonthly();
  const primeRequired = usePrimeRequired();
  const winner = useSteadyResults()[0];
  const { series, envelope, switches } = useChartData();
  const unavailable = useWinnerTableUnavailable();
  const id = useId().replace(/[^\w-]/g, "");
  // 軸の上限を超える線は描画領域で切る（上端に張り付けると頭打ちに見えるため）。
  // url(#…) で参照するので、useId の値から記号を除いて使う。
  const clipId = `plot-${id}`;
  const captionId = `caption-${id}`;
  const yMax = primeRequired ? 52000 : 46000;
  const yTicks = [
    0,
    10000,
    20000,
    30000,
    40000,
    ...(primeRequired ? [50000] : []),
  ];
  const x = (v: number) =>
    PAD_LEFT + ((W - PAD_LEFT - PAD_RIGHT) * v) / CHART_MAX_AVG_GB;
  const y = (v: number) => PAD_TOP + (PLOT_BOTTOM - PAD_TOP) * (1 - v / yMax);
  const switchTexts = switches.map((s) => formatStepGb(s.avg));
  const placements = placeAxisLabels(
    switches.map((s) => x(s.avg)),
    switchTexts.map((text) => text.length * DIGIT_WIDTH),
    PAD_LEFT,
    W - PAD_RIGHT,
    SWITCH_LABEL_GAP,
  );
  const switchRows = Math.max(0, ...placements.map((p) => p.row + 1));
  const tickY = PLOT_BOTTOM + 22;
  const switchY = (row: number) => tickY + SWITCH_ROW_HEIGHT * (row + 1);
  const H = switchY(switchRows - 1) + 22;
  const inRange = avg <= CHART_MAX_AVG_GB;
  const markerX = x(Math.min(avg, CHART_MAX_AVG_GB));

  return (
    <Paper
      component="figure"
      variant="outlined"
      sx={{ m: 0, p: 2, borderRadius: 3.5 }}
    >
      <Box
        tabIndex={0}
        role="region"
        aria-label="月平均と年平均のグラフ（横にスクロールできます）"
        sx={{ overflowX: "auto" }}
      >
        <Box
          component="svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="月平均の使用量ごとの年平均のグラフ"
          aria-describedby={captionId}
          sx={{
            width: "100%",
            minWidth: MIN_CHART_WIDTH_PX,
            height: "auto",
            display: "block",
            color: "text.secondary",
          }}
        >
          {yTicks.map((v) => (
            <g key={v}>
              <line
                x1={PAD_LEFT}
                x2={W - PAD_RIGHT}
                y1={y(v)}
                y2={y(v)}
                stroke="currentColor"
                strokeOpacity={0.25}
              />
              <text
                x={PAD_LEFT - 6}
                y={y(v) + 4}
                textAnchor="end"
                fontSize={FONT_SIZE}
                fill="currentColor"
                fontFamily="monospace"
              >
                {v === 0 ? "0" : `${v / 10000}万`}
              </text>
            </g>
          ))}
          <text
            x={4}
            y={PAD_TOP + 4}
            fontSize={FONT_SIZE}
            fill="currentColor"
            dominantBaseline="hanging"
            transform={`rotate(-90 4 ${PAD_TOP + 4})`}
            textAnchor="end"
          >
            年平均（円）
          </text>
          {X_TICKS.map((v) => (
            <text
              key={v}
              x={x(v)}
              y={tickY}
              textAnchor="middle"
              fontSize={FONT_SIZE}
              fill="currentColor"
              fontFamily="monospace"
            >
              {v}
            </text>
          ))}
          <text
            x={W - PAD_RIGHT}
            y={H - 2}
            textAnchor="end"
            fontSize={FONT_SIZE}
            fill="currentColor"
          >
            月平均（GB/月）
          </text>
          <defs>
            <clipPath id={clipId}>
              <rect
                x={PAD_LEFT}
                y={PAD_TOP}
                width={W - PAD_LEFT - PAD_RIGHT}
                height={PLOT_BOTTOM - PAD_TOP}
              />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            {series.map((s, i) => (
              <path
                key={s.id}
                d={pathOf(s, x, y)}
                fill="none"
                stroke={colorOfSeries(s.id, i)}
                strokeWidth={2}
                strokeDasharray={dashOfSeries(s.id, i) || undefined}
              />
            ))}
            {/* 最安の線はテーマの主色に合わせ、ライト／ダークの両方で読めるようにする。 */}
            {envelope ? (
              <Box
                component="path"
                d={pathOf(envelope, x, y)}
                fill="none"
                stroke="currentColor"
                sx={{ color: "primary.main" }}
                strokeWidth={4}
                strokeOpacity={0.85}
                strokeDasharray="1 6"
                strokeLinecap="round"
              />
            ) : null}
          </g>
          {/* 最安の買い方が変わる点：最安の線から横軸へ縦の線を下ろし、軸の下に値を書く。 */}
          <Box component="g" sx={{ color: "primary.main" }}>
            {switches.map((s, i) => (
              <g key={s.avg}>
                <line
                  x1={x(s.avg)}
                  x2={x(s.avg)}
                  y1={Math.max(y(s.cost), PAD_TOP)}
                  y2={PLOT_BOTTOM + 6}
                  stroke="currentColor"
                  strokeWidth={1}
                  strokeOpacity={0.7}
                  strokeDasharray="2 3"
                />
                {s.cost <= yMax ? (
                  <circle
                    cx={x(s.avg)}
                    cy={y(s.cost)}
                    r={3}
                    fill="currentColor"
                  />
                ) : null}
                <text
                  x={placements[i]?.start ?? x(s.avg)}
                  y={switchY(placements[i]?.row ?? 0)}
                  fontSize={FONT_SIZE}
                  fill="currentColor"
                  fontFamily="monospace"
                  fontWeight={700}
                >
                  {switchTexts[i]}
                </text>
              </g>
            ))}
          </Box>
          {inRange ? (
            <line
              x1={markerX}
              x2={markerX}
              y1={PAD_TOP}
              y2={PLOT_BOTTOM}
              stroke="currentColor"
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
          ) : null}
          {inRange && winner && winner.annualCost <= yMax ? (
            <Box
              component="circle"
              cx={markerX}
              cy={y(winner.annualCost)}
              r={5.5}
              sx={{ fill: "currentColor", color: "primary.main" }}
              stroke="white"
              strokeWidth={1.5}
            />
          ) : null}
        </Box>
      </Box>
      <Box
        component="ul"
        aria-label="グラフの凡例"
        sx={{
          display: "flex",
          flexWrap: "wrap",
          columnGap: 2,
          rowGap: 0.75,
          mt: 1.25,
          mb: 0,
          p: 0,
          listStyle: "none",
          fontSize: 14,
          color: "text.secondary",
        }}
      >
        {series.map((s, i) => (
          <Box
            key={s.id}
            component="li"
            sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}
          >
            <LegendSwatch
              color={colorOfSeries(s.id, i)}
              dash={dashOfSeries(s.id, i)}
            />
            {s.label}
          </Box>
        ))}
        {envelope ? (
          <Box
            component="li"
            sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}
          >
            <Box
              component="span"
              aria-hidden
              sx={{
                width: 28,
                borderTop: 4,
                borderTopStyle: "dotted",
                borderColor: "primary.main",
              }}
            />
            すべての買い方の中で最安（年1回＋買い足しなどを含む）
          </Box>
        ) : null}
        {switches.length > 0 ? (
          <Box
            component="li"
            sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}
          >
            <Box
              component="span"
              aria-hidden
              sx={{
                width: 28,
                textAlign: "center",
                fontFamily: "monospace",
                fontWeight: 700,
                color: "primary.main",
              }}
            >
              0.00
            </Box>
            最安の買い方が変わる月平均（GB/月）
          </Box>
        ) : null}
      </Box>
      <Typography
        id={captionId}
        component="figcaption"
        sx={{ fontSize: 14, color: "text.secondary", mt: 1 }}
      >
        各線は、そのトッピングだけを買い直し続けたときの年平均で、
        {CHART_STEP_GB}
        GB刻みで計算した点を直線で結んでいます。
        {envelope
          ? `点線はすべての買い方の中の最安で、02の結論と同じ計算です。横軸の下の値（${switchTexts.join("・")} GB/月）は、その月平均から最安の買い方が変わる点で、下の表の行の境目です（グラフは40GBまで）。`
          : ""}
        縦の破線が今の入力
        {inRange
          ? `（${formatF2(avg)} GB/月）で、丸印がそこでの最安（年平均 ${winner ? formatYen(winner.annualCost) : "—"} 円）です。`
          : "です（グラフの範囲外）。"}
        {primeRequired
          ? " プライムが必要な設定のため、各線にはプライム単独の年会費を足しています。"
          : ""}
        数値は下の表でも確かめられます。
      </Typography>
      {unavailable ? (
        <Box sx={{ mt: 1 }}>
          <WinnerTableNote
            unavailable={unavailable}
            what="すべての買い方の中で最安の線と、最安が変わる値"
          />
        </Box>
      ) : null}
    </Paper>
  );
};
