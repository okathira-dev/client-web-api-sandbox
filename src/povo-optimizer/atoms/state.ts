/**
 * 入力と計算結果の状態。入力は保存しない（ページを閉じれば消える）。
 *
 * 計算結果は入力から派生する atom で持つ。条件（プライム・追加トッピング・開始日）だけに
 * 依存する重い計算（月平均ごとの最適一覧）は、月平均を動かしても作り直さない。
 */

import { atom, useAtomValue, useSetAtom } from "jotai";
import { unwrap } from "jotai/utils";

import {
  CATALOG_TOPPINGS,
  PRIME_BUNDLES,
  PRIME_STANDALONE_ANNUAL_JPY,
} from "../consts/catalog";
import {
  AVG_MONTHLY_MAX_GB,
  AVG_MONTHLY_MIN_GB,
  CHART_MAX_AVG_GB,
  CHART_SERIES_IDS,
  DEFAULT_AVG_MONTHLY_GB,
} from "../consts/model";
import {
  type ComboSearchResult,
  finishEventAnalysis,
  prepareEventAnalysis,
} from "../domain/eventAnalysis";
import {
  clampEventDays,
  clampEventTotalGb,
  type UsageEvent,
} from "../domain/events";
import {
  buildRangeTable,
  chartHundredths,
  envelopeSeries,
  repeatSeries,
} from "../domain/rangeTable";
import {
  buildStrategyGroups,
  createSteadyEvaluator,
  isRolling,
} from "../domain/strategies";
import {
  capacitySlackOf,
  findSwitchPoints,
  headroomOf,
} from "../domain/tolerance";
import type { BundlePricing, PlanContext, Topping } from "../domain/types";
import { buildWinnerGrid } from "../domain/winnerGrid";
import { isValidIsoDate, todayIso } from "../utils/date";
import { searchComboInWorker } from "../workers/client";

const avgMonthlyAtom = atom(DEFAULT_AVG_MONTHLY_GB);
const primeRequiredAtom = atom(false);
const bundlePricingAtom = atom<BundlePricing>("campaign");
const horizonStartAtom = atom(todayIso());
const customToppingsAtom = atom<readonly Topping[]>([]);
const eventsAtom = atom<readonly UsageEvent[]>([]);
const idSeqAtom = atom(0);

const clampAvgMonthly = (value: number) =>
  Math.min(Math.max(value, AVG_MONTHLY_MIN_GB), AVG_MONTHLY_MAX_GB);

const setAvgMonthlyAtom = atom(null, (_get, set, value: number) => {
  if (Number.isFinite(value)) set(avgMonthlyAtom, clampAvgMonthly(value));
});

const setHorizonStartAtom = atom(null, (_get, set, value: string) => {
  if (isValidIsoDate(value)) set(horizonStartAtom, value);
});

const nextIdAtom = atom(null, (get, set, prefix: string) => {
  const next = get(idSeqAtom) + 1;
  set(idSeqAtom, next);
  return `${prefix}${next}`;
});

const addCustomToppingAtom = atom(
  null,
  (_get, set, topping: Omit<Topping, "id" | "origin">) => {
    const id = set(nextIdAtom, "custom");
    set(customToppingsAtom, (list) => [
      ...list,
      { ...topping, id, origin: "custom" },
    ]);
  },
);

const removeCustomToppingAtom = atom(null, (_get, set, id: string) => {
  set(customToppingsAtom, (list) => list.filter((t) => t.id !== id));
});

/** 期間合計と日数を入力の範囲に収める。 */
const sanitizeEvent = <T extends Pick<UsageEvent, "days" | "totalGb">>(
  event: T,
): T => ({
  ...event,
  days: clampEventDays(event.days),
  totalGb: clampEventTotalGb(event.totalGb),
});

const addEventAtom = atom(
  null,
  (get, set, event: Omit<UsageEvent, "id" | "start">) => {
    const id = set(nextIdAtom, "ev");
    set(eventsAtom, (list) => [
      ...list,
      sanitizeEvent({ ...event, id, start: get(horizonStartAtom) }),
    ]);
  },
);

const updateEventAtom = atom(
  null,
  (
    _get,
    set,
    update: { id: string; patch: Partial<Omit<UsageEvent, "id">> },
  ) => {
    set(eventsAtom, (list) =>
      list.map((e) =>
        e.id === update.id ? sanitizeEvent({ ...e, ...update.patch }) : e,
      ),
    );
  },
);

const removeEventAtom = atom(null, (_get, set, id: string) => {
  set(eventsAtom, (list) => list.filter((e) => e.id !== id));
});

export const useAvgMonthly = () => useAtomValue(avgMonthlyAtom);
export const useSetAvgMonthly = () => useSetAtom(setAvgMonthlyAtom);

export const usePrimeRequired = () => useAtomValue(primeRequiredAtom);
export const useSetPrimeRequired = () => useSetAtom(primeRequiredAtom);

export const useBundlePricing = () => useAtomValue(bundlePricingAtom);
export const useSetBundlePricing = () => useSetAtom(bundlePricingAtom);

export const useHorizonStart = () => useAtomValue(horizonStartAtom);
export const useSetHorizonStart = () => useSetAtom(setHorizonStartAtom);

export const useCustomToppings = () => useAtomValue(customToppingsAtom);
export const useAddCustomTopping = () => useSetAtom(addCustomToppingAtom);
export const useRemoveCustomTopping = () => useSetAtom(removeCustomToppingAtom);

export const useEvents = () => useAtomValue(eventsAtom);
export const useAddEvent = () => useSetAtom(addEventAtom);
export const useUpdateEvent = () => useSetAtom(updateEventAtom);
export const useRemoveEvent = () => useSetAtom(removeEventAtom);

/* ============ 計算結果 ============ */

const contextAtom = atom<PlanContext>((get) => ({
  toppings: [...CATALOG_TOPPINGS, ...get(customToppingsAtom)],
  bundles: PRIME_BUNDLES,
  prime: {
    required: get(primeRequiredAtom),
    bundlePricing: get(bundlePricingAtom),
  },
  horizonStart: get(horizonStartAtom),
}));

const evaluatorAtom = atom((get) => createSteadyEvaluator(get(contextAtom)));
const groupsAtom = atom((get) => buildStrategyGroups(get(contextAtom)));

/** プライムの要・不要だけを切り替えた評価器（結論のプライム比較用）。 */
const dataOnlyEvaluatorAtom = atom((get) =>
  createSteadyEvaluator({
    ...get(contextAtom),
    prime: { required: false, bundlePricing: get(bundlePricingAtom) },
  }),
);
const withPrimeEvaluatorAtom = atom((get) =>
  createSteadyEvaluator({
    ...get(contextAtom),
    prime: { required: true, bundlePricing: get(bundlePricingAtom) },
  }),
);

const steadyResultsAtom = atom((get) =>
  get(evaluatorAtom)(get(avgMonthlyAtom)),
);
const winnerAtom = atom((get) => get(steadyResultsAtom)[0] ?? null);

const primeComparisonAtom = atom((get) => {
  const avg = get(avgMonthlyAtom);
  const dataOnly = get(dataOnlyEvaluatorAtom)(avg, { winnerOnly: true })[0];
  const withPrime = get(withPrimeEvaluatorAtom)(avg, { winnerOnly: true })[0];
  if (!dataOnly || !withPrime) return null;
  return {
    dataOnly,
    dataOnlyPlusPrime: dataOnly.annualCost + PRIME_STANDALONE_ANNUAL_JPY,
    withPrime,
  };
});

const winnerGridAtom = atom((get) => buildWinnerGrid(get(evaluatorAtom)));
const rangeTableAtom = atom((get) => buildRangeTable(get(winnerGridAtom)));

const toleranceAtom = atom((get) => {
  const winner = get(winnerAtom);
  if (!winner) return null;
  const avg = get(avgMonthlyAtom);
  return {
    winner,
    switchPoints: findSwitchPoints(
      get(evaluatorAtom),
      get(winnerGridAtom),
      avg,
      winner,
    ),
    headroom: headroomOf(winner, get(steadyResultsAtom)[1] ?? null),
    capacity: capacitySlackOf(winner, avg, get(horizonStartAtom)),
  };
});

const chartAtom = atom((get) => {
  const ctx = get(contextAtom);
  const hundredths = chartHundredths(CHART_MAX_AVG_GB);
  const rolling = ctx.toppings.filter(isRolling);
  const shown = rolling.filter(
    (t) =>
      CHART_SERIES_IDS.includes(t.id) ||
      (t.origin === "custom" && Number.isFinite(t.capacityGb)),
  );
  return {
    series: repeatSeries(shown, hundredths, ctx.prime.required),
    envelope: envelopeSeries(get(winnerGridAtom), hundredths),
  };
});

const eventDraftAtom = atom((get) =>
  prepareEventAnalysis(
    get(avgMonthlyAtom),
    get(eventsAtom),
    get(contextAtom),
    get(winnerAtom),
    get(groupsAtom),
  ),
);

// 併用案の探索の進み具合（0〜1、目安）。ワーカーからの報告は頻繁に届くので、ゲージを出している間
// （この atom を使う画面があるとき）だけ画面の状態に写す。
let latestComboProgress = 0;
let showComboProgress: ((fraction: number) => void) | null = null;
const reportComboProgress = (fraction: number) => {
  latestComboProgress = fraction;
  showComboProgress?.(fraction);
};
// 新しい探索を始めるときに 0 に戻す。探索の atom の読み取り中に呼ぶので、画面の状態への反映は後に回す。
const resetComboProgress = () => {
  latestComboProgress = 0;
  queueMicrotask(() => showComboProgress?.(latestComboProgress));
};
const comboProgressAtom = atom(0);
comboProgressAtom.onMount = (set) => {
  set(latestComboProgress);
  showComboProgress = set;
  return () => {
    showComboProgress = null;
    // 次にゲージを出したとき、最初の描画に前回の値が出ないようにする。
    set(0);
  };
};

// 併用案は打ち切らずに最安を探すので時間がかかることがある。別のスレッド（ワーカー）で探し、
// 入力が変わったら前の探索は止める。探している間（null）は、併用案のない順位表を出す。
// 探索に失敗したときは "failed" とし、併用案を含まない順位表であることを画面で示す（画面全体は止めない）。
const comboSearchAtom = unwrap(
  atom(
    async (get, { signal }): Promise<ComboSearchResult | "failed" | null> => {
      resetComboProgress();
      try {
        return await searchComboInWorker(
          {
            avgMonthly: get(avgMonthlyAtom),
            events: get(eventsAtom),
            ctx: get(contextAtom),
            steadyWinner: get(winnerAtom),
          },
          signal,
          reportComboProgress,
        );
      } catch {
        // 入力が変わって止めた探索は、次の探索の結果を待つ（失敗ではない）。
        return signal.aborted ? null : "failed";
      }
    },
  ),
  () => null,
);

const eventAnalysisAtom = atom((get) =>
  finishEventAnalysis(
    get(eventDraftAtom),
    get(comboSearchAtom),
    get(contextAtom),
    get(groupsAtom),
  ),
);

export const usePlanContext = () => useAtomValue(contextAtom);
export const useSteadyResults = () => useAtomValue(steadyResultsAtom);
export const useWinner = () => useAtomValue(winnerAtom);
export const usePrimeComparison = () => useAtomValue(primeComparisonAtom);
export const useRangeTable = () => useAtomValue(rangeTableAtom);
export const useTolerance = () => useAtomValue(toleranceAtom);
export const useChartData = () => useAtomValue(chartAtom);
export const useEventAnalysis = () => useAtomValue(eventAnalysisAtom);
export const useComboProgress = () => useAtomValue(comboProgressAtom);
