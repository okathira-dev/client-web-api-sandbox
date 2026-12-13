import { Box, Paper, Typography } from "@mui/material";
import { useId } from "react";

import {
  useAvgMonthly,
  useChartData,
  usePrimeRequired,
} from "../../atoms/state";
import { CHART_MAX_AVG_GB } from "../../consts/model";
import type { ChartSeries } from "../../domain/rangeTable";
import { colorOfSeries } from "./consts";

const W = 720;
const H = 340;
const PAD_LEFT = 58;
const PAD_RIGHT = 10;
const PAD_TOP = 12;
const PAD_BOTTOM = 34;
const X_TICKS = [0, 10, 20, 30, 40];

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

export const CostChart = () => {
  const avg = useAvgMonthly();
  const primeRequired = usePrimeRequired();
  const { series, envelope } = useChartData();
  // 軸の上限を超える線は描画領域で切る（上端に張り付けると頭打ちに見えるため）。
  // url(#…) で参照するので、useId の値から記号を除いて使う。
  const clipId = `plot-${useId().replace(/[^\w-]/g, "")}`;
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
  const markerX = x(Math.min(avg, CHART_MAX_AVG_GB));

  return (
    <Paper
      component="figure"
      variant="outlined"
      sx={{ m: 0, p: 2, borderRadius: 3.5 }}
    >
      <Box
        component="svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="月平均使用量と年コストのグラフ"
        sx={{
          width: "100%",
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
              fontSize={11}
              fill="currentColor"
              fontFamily="monospace"
            >
              {v / 1000}k
            </text>
          </g>
        ))}
        {X_TICKS.map((v) => (
          <text
            key={v}
            x={x(v)}
            y={H - 12}
            textAnchor="middle"
            fontSize={11}
            fill="currentColor"
            fontFamily="monospace"
          >
            {v}
          </text>
        ))}
        <text
          x={W - PAD_RIGHT - 44}
          y={H - 12}
          textAnchor="end"
          fontSize={11}
          fill="currentColor"
        >
          GB/月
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
            />
          ))}
          {/* 最安の点線はテーマの主色に合わせ、ライト／ダークの両方で読めるようにする。 */}
          <Box
            component="path"
            d={pathOf(envelope, x, y)}
            fill="none"
            stroke="currentColor"
            sx={{ color: "primary.main" }}
            strokeWidth={3.5}
            strokeOpacity={0.7}
            strokeDasharray="2 5"
            strokeLinecap="round"
          />
        </g>
        {avg <= CHART_MAX_AVG_GB ? (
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
      </Box>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          columnGap: 2,
          rowGap: 0.75,
          mt: 1.25,
          fontSize: 12.5,
          color: "text.secondary",
        }}
      >
        {series.map((s, i) => (
          <Box
            key={s.id}
            component="span"
            sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}
          >
            <Box
              component="span"
              sx={{
                width: 18,
                height: 4,
                borderRadius: 1,
                bgcolor: colorOfSeries(s.id, i),
              }}
            />
            {s.label}
          </Box>
        ))}
        <Box
          component="span"
          sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}
        >
          <Box
            component="span"
            sx={{
              width: 18,
              borderTop: 3,
              borderTopStyle: "dotted",
              borderColor: "primary.main",
            }}
          />
          全戦略の最安（年1回＋不足分などを含む）
        </Box>
      </Box>
      <Typography
        component="figcaption"
        sx={{ fontSize: 12.5, color: "text.secondary", mt: 1 }}
      >
        各線は、そのトッピングだけを繰り返し買ったときの年コスト（長期平均）です。点線は全戦略の中の最安で、
        03節の結論と同じ値です。縦の破線が現在の入力（
        {avg > CHART_MAX_AVG_GB ? "グラフの範囲外" : `${avg} GB/月`}）。
        {primeRequired
          ? " プライムが必要な設定のため、各線にはプライム単独の年会費を足しています。"
          : ""}
      </Typography>
    </Paper>
  );
};
