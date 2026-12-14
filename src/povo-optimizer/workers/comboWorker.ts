/**
 * 併用案の探索ワーカー。
 *
 * 併用案は打ち切らずに最安を探すので、入力によっては数秒かかる。画面の操作が止まらないよう、
 * 探索だけをここで行う。1リクエストごとに結果を1回返す。入力が変わったときは、呼び出し側が
 * ワーカーごと止めて作り直す（探索の途中で止める手段を持たないため）。
 */

import {
  prepareEventAnalysis,
  searchEventCombo,
} from "../domain/eventAnalysis";
import { buildStrategyGroups } from "../domain/strategies";
import type { ComboWorkerRequest, ComboWorkerResponse } from "./protocol";

self.addEventListener("message", (event: MessageEvent<ComboWorkerRequest>) => {
  const { requestId, avgMonthly, events, ctx, steadyWinner } = event.data;
  try {
    const groups = buildStrategyGroups(ctx);
    const draft = prepareEventAnalysis(
      avgMonthly,
      events,
      ctx,
      steadyWinner,
      groups,
    );
    const result = searchEventCombo(draft, ctx, groups);
    self.postMessage({
      requestId,
      type: "done",
      result,
    } satisfies ComboWorkerResponse);
  } catch (error) {
    self.postMessage({
      requestId,
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    } satisfies ComboWorkerResponse);
  }
});
