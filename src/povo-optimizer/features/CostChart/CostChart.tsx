import { Box, Paper, Typography } from "@mui/material";
import { useId } from "react";

import {
  useAvgMonthly,
  useChartData,
  usePrimeRequired,
  useSteadyResults,
} from "../../atoms/state";
import { CHART_MAX_AVG_GB, SWITCH_SCAN_STEP_GB } from "../../consts/model";
import type { ChartSeries } from "../../domain/rangeTable";
import { formatF2, formatYen } from "../../utils/format";
import { colorOfSeries, dashOfSeries } from "./consts";

const W = 720;
const H = 340;
const PAD_LEFT = 62;
const PAD_RIGHT = 12;
const PAD_TOP = 12;
const PAD_BOTTOM = 38;
const X_TICKS = [0, 10, 20, 30, 40];
const FONT_SIZE = 13;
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
  const { series, envelope } = useChartData();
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
  const y = (v: number) =>
    PAD_TOP + (H - PAD_TOP - PAD_BOTTOM) * (1 - v / yMax);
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
            fontSize={FONT_SIZE - 1}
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
              y={H - 16}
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
            fontSize={FONT_SIZE - 1}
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
                height={H - PAD_TOP - PAD_BOTTOM}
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
          </g>
          {inRange ? (
            <line
              x1={markerX}
              x2={markerX}
              y1={PAD_TOP}
              y2={H - PAD_BOTTOM}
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
          fontSize: 12.5,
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
      </Box>
      <Typography
        id={captionId}
        component="figcaption"
        sx={{ fontSize: 12.5, color: "text.secondary", mt: 1 }}
      >
        各線は、そのトッピングだけを買い直し続けたときの年平均です。点線はすべての買い方の中の最安で、
        02の結論と同じ計算です。線は{SWITCH_SCAN_STEP_GB}
        GB刻みで計算した点を直線で結んでいます。縦の破線が今の入力
        {inRange
          ? `（${formatF2(avg)} GB/月）で、丸印がそこでの最安（年平均 ${winner ? formatYen(winner.annualCost) : "—"} 円）です。`
          : "です（グラフの範囲外）。"}
        {primeRequired
          ? " プライムが必要な設定のため、各線にはプライム単独の年会費を足しています。"
          : ""}
        数値は下の表でも確かめられます。
      </Typography>
    </Paper>
  );
};
