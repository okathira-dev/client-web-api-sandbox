import {
  Box,
  Button,
  Chip,
  MenuItem,
  Paper,
  TextField,
  Typography,
} from "@mui/material";

import { useUpdateEvent } from "../../atoms/state";
import { NumberField } from "../../components/NumberField";
import {
  DAYS_PER_MONTH,
  EVENT_MAX_DAYS,
  EVENT_MAX_TOTAL_GB,
  EVENT_MIN_DAYS,
} from "../../consts/model";
import {
  coverageOf,
  type EventMode,
  monthlyEquivalentOf,
  perDayOf,
  type UsageEvent,
} from "../../domain/events";
import { addDaysIso, isValidIsoDate } from "../../utils/date";
import { formatF1, formatF2, roundForInput } from "../../utils/format";

type EventCardProps = {
  event: UsageEvent;
  horizonStart: string;
  normalDailyGb: number;
  onRemove: (id: string) => void;
};

const formatTotal = (v: number) => roundForInput(v, 2);
const formatDaily = (v: number) => roundForInput(v, 3);
const formatDays = (v: number) => String(v);

export const EventCard = ({
  event,
  horizonStart,
  normalDailyGb,
  onRemove,
}: EventCardProps) => {
  const updateEvent = useUpdateEvent();
  const patch = (value: Partial<Omit<UsageEvent, "id">>) =>
    updateEvent({ id: event.id, patch: value });
  const perDay = perDayOf(event);
  const coverage = coverageOf(event, horizonStart);
  const outside = event.days - coverage.coveredDays;
  const end = addDaysIso(event.start, Math.max(event.days, 1) - 1);
  const ratio = (value: number) =>
    formatF1(value / Math.max(normalDailyGb, 1e-9));

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 2,
        borderRadius: 3,
        opacity: coverage.coveredDays === 0 ? 0.62 : 1,
      }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          gap: 1.25,
          alignItems: "center",
        }}
      >
        <Chip
          size="small"
          variant="outlined"
          color={outside > 0 ? "warning" : "primary"}
          label={
            coverage.coveredDays === 0
              ? "集計期間外"
              : outside > 0
                ? "一部が期間外"
                : "イベント"
          }
        />
        <TextField
          size="small"
          label="イベント名"
          placeholder="例：旅行"
          value={event.label}
          onChange={(e) => patch({ label: e.target.value })}
          sx={{ flex: 1, minWidth: 200 }}
        />
        <Button
          size="small"
          color="error"
          variant="outlined"
          onClick={() => onRemove(event.id)}
        >
          削除
        </Button>
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(3, 1fr)" },
          gap: 1.5,
          mt: 1.5,
        }}
      >
        <TextField
          size="small"
          label="開始日"
          type="date"
          value={event.start}
          onChange={(e) => {
            if (isValidIsoDate(e.target.value))
              patch({ start: e.target.value });
          }}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <NumberField
          label="日数"
          value={event.days}
          format={formatDays}
          unit="日間"
          step={1}
          min={EVENT_MIN_DAYS}
          max={EVENT_MAX_DAYS}
          onCommit={(value) => {
            const days = Math.min(
              Math.max(Math.round(value), EVENT_MIN_DAYS),
              EVENT_MAX_DAYS,
            );
            // 日数を変えても期間合計は保ち、日平均・月平均換算を割り直す。
            patch({ days });
          }}
        />
        <TextField
          select
          size="small"
          label="指定方法"
          value={event.mode}
          onChange={(e) => patch({ mode: e.target.value as EventMode })}
        >
          <MenuItem value="extra">通常ペースに追加で使う</MenuItem>
          <MenuItem value="total">その期間の合計がこれ</MenuItem>
        </TextField>
        <NumberField
          label="期間合計"
          value={event.totalGb}
          format={formatTotal}
          unit="GB"
          step={0.1}
          min={0}
          max={EVENT_MAX_TOTAL_GB}
          onCommit={(value) => {
            if (value >= 0) patch({ totalGb: value });
          }}
        />
        <NumberField
          label="日平均換算"
          value={perDay}
          format={formatDaily}
          unit="GB/日"
          step={0.01}
          min={0}
          onCommit={(value) => {
            if (value >= 0) patch({ totalGb: value * event.days });
          }}
        />
        <NumberField
          label="月平均換算"
          value={monthlyEquivalentOf(event)}
          format={formatTotal}
          unit="GB/月"
          step={0.1}
          min={0}
          onCommit={(value) => {
            if (value >= 0) {
              patch({ totalGb: (value / DAYS_PER_MONTH) * event.days });
            }
          }}
        />
      </Box>
      <Typography
        sx={{
          mt: 1.25,
          fontSize: 13,
          color: "text.secondary",
          bgcolor: "action.hover",
          borderRadius: 2,
          px: 1.5,
          py: 1,
        }}
      >
        期間：{event.start} 〜 {end}（{event.days}日間）。
        {event.mode === "extra"
          ? `この期間は通常ペース ${formatF2(normalDailyGb)} GB/日 に +${formatF2(perDay)} GB/日 が乗り、1日あたり約 ${formatF2(normalDailyGb + perDay)} GB（通常の ${ratio(normalDailyGb + perDay)} 倍）として計算します。`
          : `この期間の使用量そのものを ${formatF2(perDay)} GB/日（通常の ${ratio(perDay)} 倍）として計算します。通常より少なく指定すれば、使用が減る期間として扱います。`}
        {outside > 0
          ? ` ※うち ${outside}日分は集計期間（開始日から365日間）の外にあるため反映しません。`
          : ""}
      </Typography>
    </Paper>
  );
};
