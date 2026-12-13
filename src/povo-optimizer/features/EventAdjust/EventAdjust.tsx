import {
  Box,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

import {
  useAddEvent,
  useEventAnalysis,
  useEvents,
  useHorizonStart,
  useRemoveEvent,
  useSetHorizonStart,
} from "../../atoms/state";
import { Section } from "../../components/Section";
import { EVENT_QUICK_ADD_DAYS } from "../../consts/model";
import { EventCard } from "./EventCard";
import { EventResult } from "./EventResult";

export const EventAdjust = () => {
  const horizonStart = useHorizonStart();
  const setHorizonStart = useSetHorizonStart();
  const events = useEvents();
  const addEvent = useAddEvent();
  const removeEvent = useRemoveEvent();
  const analysis = useEventAnalysis();

  return (
    <Section
      no="02"
      title="突発利用の調整"
      sub="特定の日・期間だけ使用量を変えて再計算"
    >
      <Paper variant="outlined" sx={{ p: 2.25, borderRadius: 3.5 }}>
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            gap: 3,
            alignItems: "flex-end",
          }}
        >
          <Box sx={{ minWidth: 220 }}>
            <TextField
              size="small"
              type="date"
              label="集計期間の開始日"
              value={horizonStart}
              onChange={(e) => setHorizonStart(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <Typography
              sx={{ fontSize: 12.5, color: "text.secondary", mt: 0.75 }}
            >
              この日から365日間を「調整後の1年間」として計算します。サブスクはこの日に始めたものとして
              暦月の更新日を数えます。
            </Typography>
          </Box>
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
              イベントを追加
            </Typography>
            <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
              旅行・帰省・テザリングなど、その日・その期間だけの使い方を足します。
            </Typography>
            <Stack
              direction="row"
              spacing={1}
              useFlexGap
              sx={{ flexWrap: "wrap", mt: 1 }}
            >
              {EVENT_QUICK_ADD_DAYS.map((days) => (
                <Button
                  key={days}
                  size="small"
                  variant="contained"
                  onClick={() =>
                    addEvent({
                      label: `イベント${events.length + 1}`,
                      days,
                      mode: "extra",
                      totalGb: days,
                    })
                  }
                >
                  ＋ {days === 1 ? "1日だけ" : `${days}日間`}
                </Button>
              ))}
            </Stack>
          </Box>
        </Box>
        {events.length === 0 ? (
          <Typography
            sx={{
              mt: 1.5,
              p: 2,
              border: 1.5,
              borderStyle: "dashed",
              borderColor: "divider",
              borderRadius: 3,
              fontSize: 13.5,
              color: "text.secondary",
            }}
          >
            まだイベントはありません。追加すると、その期間の使用量を「期間合計」「日平均」「月平均換算」の
            どれからでも指定でき、3つは連動して換算されます。指定方法は、通常ペースに追加で使う量として
            足すか、その期間の合計そのものとして置き換えるかの2通りです。
          </Typography>
        ) : (
          <Stack spacing={1.25} sx={{ mt: 1.5 }}>
            {events.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                horizonStart={horizonStart}
                normalDailyGb={analysis.built.normalDailyGb}
                onRemove={removeEvent}
              />
            ))}
          </Stack>
        )}
        <EventResult
          analysis={analysis}
          eventCount={events.length}
          horizonStart={horizonStart}
        />
      </Paper>
    </Section>
  );
};
