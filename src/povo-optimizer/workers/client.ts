/**
 * 併用案の探索ワーカーを呼ぶ。同時に走らせるのは1件だけで、新しい依頼が来たら（または中断されたら）
 * 走っているワーカーを止めて作り直す。探索は途中で止められないため。
 */

import type { ComboSearchResult } from "../domain/eventAnalysis";
import type {
  ComboRequest,
  ComboWorkerRequest,
  ComboWorkerResponse,
} from "./protocol";

let worker: Worker | null = null;
/** 走っている依頼を中断として終わらせる（走っていなければ null）。 */
let cancelCurrent: (() => void) | null = null;
let sequence = 0;

const createWorker = () =>
  new Worker(new URL("./comboWorker.ts", import.meta.url), {
    type: "module",
    name: "povo-combo-search",
  });

const stopWorker = () => {
  worker?.terminate();
  worker = null;
};

const abortError = () => new DOMException("aborted", "AbortError");

export const searchComboInWorker = (
  request: ComboRequest,
  signal: AbortSignal,
  /** 探索の進み具合（0〜1、目安）を受け取る。 */
  onProgress?: (fraction: number) => void,
): Promise<ComboSearchResult> =>
  new Promise<ComboSearchResult>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    // 前の依頼がまだ走っていれば、その結果は要らないので止める。
    cancelCurrent?.();
    const current = worker ?? createWorker();
    worker = current;
    sequence += 1;
    const requestId = sequence;

    const cleanup = () => {
      current.removeEventListener("message", handleMessage);
      current.removeEventListener("error", handleError);
      signal.removeEventListener("abort", handleAbort);
      cancelCurrent = null;
    };
    const handleMessage = (event: MessageEvent<ComboWorkerResponse>) => {
      const response = event.data;
      if (response.requestId !== requestId) return;
      if (response.type === "progress") {
        onProgress?.(response.fraction);
        return;
      }
      cleanup();
      if (response.type === "error") reject(new Error(response.message));
      else resolve(response.result);
    };
    const handleError = (event: ErrorEvent) => {
      cleanup();
      stopWorker();
      reject(new Error(event.message || "combo-worker-crashed"));
    };
    const handleAbort = () => {
      cleanup();
      if (worker === current) stopWorker();
      reject(abortError());
    };
    cancelCurrent = handleAbort;

    current.addEventListener("message", handleMessage);
    current.addEventListener("error", handleError);
    signal.addEventListener("abort", handleAbort, { once: true });
    current.postMessage({ ...request, requestId } satisfies ComboWorkerRequest);
  });
