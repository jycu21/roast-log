/**
 * How the roast log writes its numbers and days. Tables show "—" for a value
 * nobody recorded, as the design does.
 */
import { formatClock } from "../run-sheet/run-sheet";

export const BLANK = "—";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const parts = (iso: string) => {
  const [year = "", month = "1", day = ""] = iso.slice(0, 10).split("-");
  return { year, month: MONTHS[Number(month) - 1] ?? "", monthNumber: month, day };
};

/** 2026-12-02 → 02 Dec 2026 */
export const formatDay = (iso: string): string => {
  const { year, month, day } = parts(iso);
  return `${day} ${month} ${year}`;
};

/** 2026-12-08 → 08 Dec */
export const shortDay = (iso: string): string => {
  const { month, day } = parts(iso);
  return `${day} ${month}`;
};

/** 2026-12-12 → 12.12, the planned card's day and month. */
export const dayDotMonth = (iso: string): string => {
  const { monthNumber, day } = parts(iso);
  return `${day}.${monthNumber}`;
};

/** 0.1234 → 12.3% */
export const percentText = (fraction: number | null): string =>
  fraction === null ? BLANK : `${(fraction * 100).toFixed(1)}%`;

/** 5000 → 5.0 */
export const kgText = (grams: number): string => (grams / 1000).toFixed(1);

/** 85 → 85.00 */
export const scoreText = (score: number | null): string => (score === null ? BLANK : score.toFixed(2));

export const clockText = (seconds: number | null): string => (seconds === null ? BLANK : formatClock(seconds));

export const gramsText = (grams: number | null): string => (grams === null ? BLANK : `${grams} g`);

export const celsiusText = (celsius: number | null): string => (celsius === null ? BLANK : `${celsius} °C`);

/** A lot's display title: its short name when it has one. */
export const lotTitle = (lot: { name: string; shortName: string | null }): string =>
  lot.shortName?.trim() || lot.name.trim();

const isRealDay = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const iso = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** "02 Dec 2026", "2 december 2026" or "2026-12-02". Undefined when it is not a day. */
export const parseDay = (text: string): string | null | undefined => {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const [year, month, day] = isoMatch.slice(1).map(Number) as [number, number, number];
    return isRealDay(year, month, day) ? iso(year, month, day) : undefined;
  }
  const named = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})$/i.exec(trimmed);
  if (!named) return undefined;
  const month = MONTHS.findIndex((m) => m.toLowerCase() === named[2]!.toLowerCase()) + 1;
  const day = Number(named[1]);
  const year = Number(named[3]);
  return month > 0 && isRealDay(year, month, day) ? iso(year, month, day) : undefined;
};

