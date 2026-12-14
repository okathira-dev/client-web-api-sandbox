/** 併用案の探索ワーカーとのやりとり。requestId で応答を対応付ける。 */

import type { ComboSearchResult } from "../domain/eventAnalysis";
import type { UsageEvent } from "../domain/events";
import type { Evaluation, PlanContext } from "../domain/types";

export type ComboRequest = {
  avgMonthly: number;
  events: readonly UsageEvent[];
  ctx: PlanContext;
  steadyWinner: Evaluation | null;
};

export type ComboWorkerRequest = ComboRequest & { requestId: number };

export type ComboWorkerResponse =
  | { requestId: number; type: "done"; result: ComboSearchResult }
  | { requestId: number; type: "error"; message: string };
