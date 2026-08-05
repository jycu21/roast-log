import { EMPTY } from "../../shared/lib/format";

/**
 * Roast times are entered and displayed as m:ss and stored as whole seconds.
 * The API is the store of record for seconds (§6); these two functions are the
 * only place the string form is produced or consumed.
 */

/** "9:44" → 584. Returns undefined for anything that is not m:ss. */
export function parseClock(value: string): number | undefined {
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(value.trim());
  if (!match) return undefined;
  const [, minutes, seconds] = match;
  // The regex guarantees both groups, but noUncheckedIndexedAccess does not
  // know that.
  if (minutes === undefined || seconds === undefined) return undefined;
  return Number(minutes) * 60 + Number(seconds);
}

/** 584 → "9:44". Negative and non-finite inputs collapse to the em dash. */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return EMPTY;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
