/**
 * 併用案の探索ワーカー。
 *
 * 併用案は打ち切らずに最安を探すので、入力によっては数秒かかる。画面の操作が止まらないよう、
 * 探索だけをここで行う。1リクエストごとに、進み具合を何度かと結果を1回返す。入力が変わったときは、
 * 呼び出し側がワーカーごと止めて作り直す（探索の途中で止める手段を持たないため）。
 */

import {
  prepareEventAnalysis,
  searchEventCombo,
} from "../domain/eventAnalysis";
import { buildStrategyGroups } from "../domain/strategies";
import type { ComboWorkerRequest, ComboWorkerResponse } from "./protocol";

/** 進み具合を送る間隔（ミリ秒）。探索からは細かく届くので、画面の更新に足りる程度に間引く。 */
const PROGRESS_INTERVAL_MS = 100;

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
    let sentAt = performance.now();
    let sent = 0;
    const result = searchEventCombo(draft, ctx, groups, (fraction) => {
      const now = performance.now();
      if (now - sentAt < PROGRESS_INTERVAL_MS || fraction <= sent) return;
      sentAt = now;
      sent = fraction;
      self.postMessage({
        requestId,
        type: "progress",
        fraction,
      } satisfies ComboWorkerResponse);
    });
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
