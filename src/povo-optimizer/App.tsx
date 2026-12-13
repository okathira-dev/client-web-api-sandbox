import { Container, Stack } from "@mui/material";

import { SocialIcons } from "../shared/components/SocialIcons";
import { Section } from "./components/Section";
import { CatalogTable } from "./features/CatalogTable";
import { Conclusion } from "./features/Conclusion";
import { CostChart } from "./features/CostChart";
import { EventAdjust } from "./features/EventAdjust";
import { Intro } from "./features/Intro";
import { LogicExplanation } from "./features/LogicExplanation";
import { Notes } from "./features/Notes";
import { RangeTable } from "./features/RangeTable";
import { StrategyRanking } from "./features/StrategyRanking";
import { SwitchPoints } from "./features/SwitchPoints";
import { UsageInput } from "./features/UsageInput";

const GITHUB_URL =
  "https://github.com/okathira-dev/client-web-api-sandbox/tree/main/src/povo-optimizer";

export const App = () => (
  <Container
    maxWidth={false}
    sx={{ py: 2.5, pb: 7, maxWidth: 1060, position: "relative" }}
  >
    <SocialIcons githubURL={GITHUB_URL} />
    <Intro />
    <Stack spacing={3.5} sx={{ mt: 3.5 }}>
      <UsageInput />
      <EventAdjust />
      <Conclusion />
      <StrategyRanking />
      <SwitchPoints />
      <Section
        no="06"
        title="月平均を動かしたときのコスト"
        sub="グラフと最適のレンジ表（年コスト）"
      >
        <CostChart />
        <RangeTable />
      </Section>
      <LogicExplanation />
      <CatalogTable />
    </Stack>
    <Notes />
  </Container>
);
