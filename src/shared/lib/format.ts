/**
 * Generic formatting primitives. Nothing here knows what a roast is — domain
 * quantities live in entities/measurement.
 */

/** The design's placeholder for "no value". An em dash, not a hyphen. */
export const EMPTY = "—";

/** `undefined`/`null` → the em dash, otherwise run the formatter. */
export function orEmpty<T>(
  value: T | null | undefined,
  format: (value: T) => string,
): string {
  return value === null || value === undefined ? EMPTY : format(value);
}

/** Fixed-decimal percentage, e.g. 16.8 → "16.8%". */
export const formatPercent = (value: number, digits = 1): string =>
  `${value.toFixed(digits)}%`;

/** Cupping totals are always shown to two decimals: 87.25, 86.00. */
export const formatScore = (value: number): string => value.toFixed(2);

/** Batch numbers are zero-padded to two digits everywhere in the design. */
export const formatBatch = (value: number | string): string =>
  String(value).padStart(2, "0");

const DAY_MONTH = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
});

/**
 * ISO date → the design's "01 AUG" stamp.
 *
 * Parsed as UTC deliberately: a bare `new Date('2026-08-01')` is midnight UTC,
 * and formatting it in a negative-offset local zone renders the day before.
 */
export function formatDayMonth(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return EMPTY;
  return DAY_MONTH.format(parsed).replace(/\s+/g, " ").toUpperCase();
}
