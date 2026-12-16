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
const formatLimit = (v: number) =>
  (Math.floor(v * 100) / 100).toLocaleString("ja-JP");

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
  const maxPerDay = EVENT_MAX_TOTAL_GB / event.days;
  const maxPerMonth = maxPerDay * DAYS_PER_MONTH;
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
              ? "計算する1年の外"
              : outside > 0
                ? "一部が1年の外"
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
          gridTemplateColumns: {
            xs: "1fr",
            sm: "1fr 1fr",
            md: "repeat(3, 1fr)",
          },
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
          integer
          min={EVENT_MIN_DAYS}
          max={EVENT_MAX_DAYS}
          rangeText={`${EVENT_MIN_DAYS}〜${EVENT_MAX_DAYS}日`}
          fullWidth
          // 日数を変えても期間合計は保ち、日平均・月平均換算を割り直す。
          onCommit={(days) => patch({ days })}
        />
        <TextField
          select
          size="small"
          label="指定方法"
          value={event.mode}
          onChange={(e) => patch({ mode: e.target.value as EventMode })}
          sx={{ gridColumn: { sm: "1 / -1", md: "auto" } }}
        >
          <MenuItem value="extra">普段の量に上乗せして使う量</MenuItem>
          <MenuItem value="total">この期間に使う量の合計</MenuItem>
        </TextField>
        <NumberField
          label="期間合計"
          value={event.totalGb}
          format={formatTotal}
          unit="GB"
          min={0}
          max={EVENT_MAX_TOTAL_GB}
          rangeText={`0〜${formatLimit(EVENT_MAX_TOTAL_GB)}GB`}
          fullWidth
          onCommit={(totalGb) => patch({ totalGb, source: undefined })}
        />
        <NumberField
          label="1日あたり"
          value={perDay}
          format={formatDaily}
          unit="GB/日"
          min={0}
          max={maxPerDay}
          rangeText={`0〜${formatLimit(maxPerDay)}GB/日`}
          fullWidth
          onCommit={(value) =>
            patch({
              totalGb: value * event.days,
              source: { value, days: event.days, period: 1 },
            })
          }
        />
        <NumberField
          label="月あたりに換算"
          value={monthlyEquivalentOf(event)}
          format={formatTotal}
          unit="GB/月"
          min={0}
          max={maxPerMonth}
          rangeText={`0〜${formatLimit(maxPerMonth)}GB/月`}
          fullWidth
          onCommit={(value) =>
            patch({
              totalGb: (value / DAYS_PER_MONTH) * event.days,
              source: { value, days: event.days, period: DAYS_PER_MONTH },
            })
          }
        />
      </Box>
      <Typography
        sx={{
          mt: 1.25,
          fontSize: 14,
          color: "text.secondary",
          bgcolor: "action.hover",
          borderRadius: 2,
          px: 1.5,
          py: 1,
        }}
      >
        期間：{event.start} 〜 {end}（{event.days}日間）。
        {event.mode === "extra"
          ? `この期間は普段の ${formatF2(normalDailyGb)} GB/日 に ${formatF2(perDay)} GB/日 を上乗せし、1日あたり約 ${formatF2(normalDailyGb + perDay)} GB（普段の ${ratio(normalDailyGb + perDay)} 倍）として計算します。`
          : `この期間は1日あたり ${formatF2(perDay)} GB（普段の ${ratio(perDay)} 倍）として計算します。普段より少なくすれば、あまり使わない期間として扱います。`}
        {outside > 0
          ? ` ※うち ${outside}日分は計算する1年（計算を始める日から365日間）の外なので、計算に入れません。`
          : ""}
      </Typography>
    </Paper>
  );
};
