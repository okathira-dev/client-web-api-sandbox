import { CATALOG_TOPPINGS, PRIME_BUNDLES } from "../consts/catalog";
import { AVG_MONTHLY_MAX_GB } from "../consts/model";
import { WINNER_TABLE } from "../consts/winnerTable";
import { dayNumberOfParts, isoOfDayNumber } from "../utils/date";
import { contextOf } from "./__fixtures__/context";
import { createSteadyEvaluator } from "./strategies";
import {
  runsOf,
  scheduleKeyOf,
  winnerTableFor,
  winnerTableInputsOf,
  winnerTableIsCurrent,
} from "./winnerTable";

/** 一覧を作るときに配信日の並びを集める4年。 */
const datesOf4Years = (): string[] => {
  const first = dayNumberOfParts({ year: 2026, month: 1, day: 1 });
  const next = dayNumberOfParts({ year: 2030, month: 1, day: 1 });
  const dates: string[] = [];
  for (let day = first; day < next; day++) dates.push(isoOfDayNumber(day));
  return dates;
};

describe("生成済みの月平均ごとの一覧（consts/winnerTable.ts）", () => {
  // 一覧はブラウザーでも CI でも作らない。食い違ったら npm run povo:table で作り直す。
  test("今のカタログと換算の定数で作られている", () => {
    expect(WINNER_TABLE.inputs).toBe(
      winnerTableInputsOf(CATALOG_TOPPINGS, PRIME_BUNDLES),
    );
    // 一覧の上限（WINNER_TABLE_MAX_GB）と入力の上限（AVG_MONTHLY_MAX_GB）も生成時と同じ。
    expect(
      winnerTableIsCurrent(WINNER_TABLE, CATALOG_TOPPINGS, PRIME_BUNDLES),
    ).toBe(true);
  });

  test("4年分のどの開始日にも、配信日の並びに合う一覧がある", () => {
    for (const iso of datesOf4Years()) {
      expect(WINNER_TABLE.schedules[scheduleKeyOf(iso)]).toBeDefined();
    }
  });

  // 全点の照合は npm run povo:table:check で行う。ここでは区間の両端と 1GB ごとの点だけを確かめる。
  test("一覧の種類ごとに、区間の両端・1GB ごと・一覧より上の点が評価器の最安と一致する", () => {
    const representatives = new Map<number, string>();
    for (const iso of datesOf4Years()) {
      const pattern = WINNER_TABLE.schedules[scheduleKeyOf(iso)];
      if (pattern !== undefined && !representatives.has(pattern)) {
        representatives.set(pattern, iso);
      }
    }
    expect(representatives.size).toBe(WINNER_TABLE.patches.length + 1);

    for (const [pattern, iso] of representatives) {
      const table = winnerTableFor(WINNER_TABLE, iso);
      if (!table) throw new Error(`${iso} の一覧がない`);
      const evaluate = createSteadyEvaluator(
        contextOf({ horizonStart: iso, primeRequired: false }),
      );
      const keyAt = (hundredths: number) =>
        evaluate(hundredths / 100, { winnerOnly: true })[0]?.key;
      const checked = new Set<number>();
      for (const segment of table.segments) {
        checked.add(segment.from);
        checked.add(segment.to);
      }
      for (let h = 100; h <= WINNER_TABLE.maxHundredths; h += 100) {
        checked.add(h);
      }
      const patch = pattern > 0 ? WINNER_TABLE.patches[pattern - 1] : null;
      if (patch) for (let h = patch.from; h <= patch.to; h++) checked.add(h);
      for (const h of checked) {
        const segment = table.segments.find((s) => s.from <= h && h <= s.to);
        expect([iso, h, keyAt(h)]).toEqual([iso, h, segment?.key]);
      }
      const lastKey = table.segments[table.segments.length - 1]?.key;
      for (const gb of [50.01, 100, AVG_MONTHLY_MAX_GB]) {
        expect([iso, gb, keyAt(Math.round(gb * 100))]).toEqual([
          iso,
          gb,
          lastKey,
        ]);
      }
    }
  });

  test("開始日が1〜28日なら同じ一覧、29〜31日の一部は差し替えた一覧になる", () => {
    const base = winnerTableFor(WINNER_TABLE, "2027-01-01");
    expect(winnerTableFor(WINNER_TABLE, "2027-06-15")).toEqual(base);
    // 4月30日に始めると最初の配信が6月1日になり、月0.47GB では 0.5GB（毎月）より 1GB（180日間）が安い。
    const late = winnerTableFor(WINNER_TABLE, "2026-04-30");
    const at = (table: typeof base, hundredths: number) =>
      table?.segments.find((s) => s.from <= hundredths && hundredths <= s.to)
        ?.key;
    expect(at(base, 47)).toBe("sub:sub05");
    expect(at(late, 47)).toBe("rep:1g180");
  });

  test("一覧の範囲外の配信日の並びなら一覧を使わない", () => {
    // 2097年3月1日に始めた4年（48回）は2月が2098〜2101年で、閏年がない（2100年は閏年でない）。
    // どの4年も閏日を1回含む2026〜2029年の並びにはない。
    expect(winnerTableFor(WINNER_TABLE, "2097-03-01")).toBeNull();
    // 開始日が違っても、配信日の並びが同じなら同じ一覧を使う。
    expect(winnerTableFor(WINNER_TABLE, "2097-01-29")).toEqual(
      winnerTableFor(WINNER_TABLE, "2028-01-30"),
    );
  });

  test("点ごとの並びを区間に縮める", () => {
    expect(runsOf([0, 3, 3, 5, 5, 3], 1, 5)).toEqual([
      [1, 3],
      [3, 5],
      [5, 3],
    ]);
  });
});
