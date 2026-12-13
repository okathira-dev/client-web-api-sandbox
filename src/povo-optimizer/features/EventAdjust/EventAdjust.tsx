import { Button, Paper, Stack, Typography } from "@mui/material";

import {
  useAddEvent,
  useEventAnalysis,
  useEvents,
  useHorizonStart,
  useRemoveEvent,
} from "../../atoms/state";
import { Section } from "../../components/Section";
import { EVENT_QUICK_ADD_DAYS } from "../../consts/model";
import { EventCard } from "./EventCard";
import { EventResult } from "./EventResult";

export const EventAdjust = () => {
  const horizonStart = useHorizonStart();
  const events = useEvents();
  const addEvent = useAddEvent();
  const removeEvent = useRemoveEvent();
  const analysis = useEventAnalysis();

  return (
    <Section
      no="03"
      title="多く使う日・期間（旅行など）"
      sub="その日だけ使う量を変えて計算し直します"
    >
      <Paper variant="outlined" sx={{ p: 2.25, borderRadius: 3.5 }}>
        <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
          旅行・帰省・テザリングなど、その日・その期間だけ使う量が変わるときに追加します。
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
            まだ追加していません。追加すると、開始日・日数・使う量を指定できます。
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
