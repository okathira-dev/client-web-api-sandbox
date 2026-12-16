/**
 * YYYY-MM-DD の日付を、UTC の通し日数で扱う。時刻とタイムゾーンは持ち込まない。
 */

const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DateParts = { year: number; month: number; day: number };

export const parseIsoDate = (iso: string): DateParts | null => {
  const match = ISO_DATE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  // 2月30日のような存在しない日付を弾く。
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
};

export const isValidIsoDate = (iso: string): boolean =>
  parseIsoDate(iso) !== null;

/** 1970-01-01 からの通し日数。不正な日付は null。 */
export const dayNumberOf = (iso: string): number | null => {
  const parts = parseIsoDate(iso);
  if (!parts) return null;
  return Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY;
};

export const dayNumberOfParts = ({ year, month, day }: DateParts): number =>
  Date.UTC(year, month - 1, day) / MS_PER_DAY;

export const isoOfDayNumber = (dayNumber: number): string =>
  new Date(dayNumber * MS_PER_DAY).toISOString().slice(0, 10);

export const addDaysIso = (iso: string, days: number): string => {
  const base = dayNumberOf(iso);
  return base === null ? iso : isoOfDayNumber(base + days);
};

/** b − a の日数。どちらかが不正なら null。 */
export const diffDaysIso = (a: string, b: string): number | null => {
  const da = dayNumberOf(a);
  const db = dayNumberOf(b);
  return da === null || db === null ? null : db - da;
};

/** 利用者の端末の暦で今日の日付。 */
export const todayIso = (now: Date = new Date()): string => {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

/** 「12/1」のような短い表記。 */
export const shortDateOf = (iso: string): string => {
  const parts = parseIsoDate(iso);
  return parts ? `${parts.month}/${parts.day}` : iso;
};

/** 「2026年12月1日」のような表記。 */
export const japaneseDateOf = (iso: string): string => {
  const parts = parseIsoDate(iso);
  return parts ? `${parts.year}年${parts.month}月${parts.day}日` : iso;
};
