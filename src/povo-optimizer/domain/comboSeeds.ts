/** 分枝限定法の初期値に使う購入列。ここに含まれない候補も後で必ず探索する。 */
import type { SpikeGroup, SpikeOption } from "./spikeCombo";

const START_GROUPS = 3;
const PEAK_GROUPS = 4;

const largeLots = (list: readonly SpikeOption[], maxGb: number) => {
  const seen = new Set<string>();
  const choices: number[] = [];
  list.forEach((o, i) => {
    if (
      o.kind !== "bucket" ||
      o.topping.capacityGb < 30 ||
      o.topping.capacityGb > maxGb ||
      seen.has(o.topping.id)
    )
      return;
    seen.add(o.topping.id);
    choices.push(i);
  });
  return choices;
};

/** 早い時期に大容量を1本置く。 */
export const earlyPathsOf = (options: readonly SpikeOption[][]) =>
  options
    .slice(0, START_GROUPS)
    .flatMap((list, g) =>
      largeLots(list, Number.POSITIVE_INFINITY).map((c) =>
        options.map((_, j) => (j === g ? c : 0)),
      ),
    );

/** 使い放題を置く期間のうち、1期間だけ日数を減らす。 */
function* partialPaths(
  path: number[],
  peaks: number[],
  groups: readonly SpikeGroup[],
  options: readonly SpikeOption[][],
) {
  if (groups.length < 8) return;
  for (const g of peaks) {
    const choice = path[g] ?? 0;
    const list = options[g] ?? [];
    if (
      list[choice]?.kind !== "unlimited" ||
      (groups[g]?.daysWithExcess ?? 0) < 5
    )
      continue;
    for (let i = 1; i < choice; i++) {
      if (list[i]?.kind === "unlimited")
        yield path.map((c, j) => (j === g ? i : c));
    }
  }
}

/** 跳ね分が1日あたりで大きい期間を使い放題にし、残りの早い期間に中長期の1本を置く。 */
export function* peakPathsOf(
  groups: readonly SpikeGroup[],
  options: readonly SpikeOption[][],
) {
  if (groups.length < 3) return;
  const peaks = groups
    .map((group, g) => ({
      g,
      rate: group.totalExcessGb / group.daysWithExcess,
    }))
    .sort((a, b) => b.rate - a.rate || a.g - b.g)
    .slice(0, PEAK_GROUPS)
    .map((v) => v.g);
  const path = groups.map(() => 0);
  for (const g of peaks) {
    const full =
      options[g]?.findIndex((o) => o.kind === "unlimited" && o.full) ?? -1;
    if (full < 0) continue;
    path[g] = full;
    let left = START_GROUPS;
    for (let j = 0; j < options.length && left > 0; j++) {
      if (path[j]) continue;
      left--;
      for (const c of largeLots(options[j] ?? [], 180)) {
        const candidate = path.map((v, i) => (i === j ? c : v));
        yield candidate;
        yield* partialPaths(candidate, peaks, groups, options);
      }
    }
  }
}
