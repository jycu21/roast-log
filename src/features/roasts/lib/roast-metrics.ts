import { formatClock } from "../../../entities/measurement";
import { EMPTY, formatPercent } from "../../../shared/lib/format";

/**
 * Derived roast metrics — scaffold §6.
 *
 * OWNERSHIP: the API is canonical for weight loss, development time and DTR on
 * a SAVED roast. It returns them as resolver fields and the UI displays those
 * values verbatim.
 *
 * This module exists for exactly one job: showing a running figure while the
 * user is still typing into the quick-entry or details form, before anything
 * has been persisted. Never call it with a saved roast's fields to "check" the
 * server — two implementations that can disagree is precisely the failure mode
 * §6 forbids.
 *
 * The fixtures in roast-metrics.test.ts are shared with the API's own tests, so
 * drift surfaces as a failing test rather than a quietly wrong batch
 * comparison.
 */

export interface WeightInput {
  greenInGrams?: number | null;
  roastedOutGrams?: number | null;
}

export interface TimeInput {
  firstCrackSeconds?: number | null;
  dropSeconds?: number | null;
}

/** (green in − roasted out) / green in, as a percentage. */
export function weightLossPct(input: WeightInput): number | undefined {
  const { greenInGrams: green, roastedOutGrams: out } = input;
  if (green == null || out == null) return undefined;
  if (green <= 0 || out <= 0 || out > green) return undefined;
  return ((green - out) / green) * 100;
}

/** drop − first crack, in seconds. */
export function developmentSeconds(input: TimeInput): number | undefined {
  const { firstCrackSeconds: fc, dropSeconds: drop } = input;
  if (fc == null || drop == null) return undefined;
  const dev = drop - fc;
  return dev > 0 ? dev : undefined;
}

/** development / total roast time, as a percentage. */
export function dtrPct(input: TimeInput): number | undefined {
  const dev = developmentSeconds(input);
  const total = input.dropSeconds;
  if (dev === undefined || total == null || total <= 0) return undefined;
  return (dev / total) * 100;
}

/* -- Formatting. Safe on saved roasts: these take the API's own numbers. ---- */

export const formatWeightLoss = (pct: number | null | undefined): string =>
  pct == null ? EMPTY : formatPercent(pct);

export const formatDtr = (pct: number | null | undefined): string =>
  pct == null ? EMPTY : formatPercent(pct);

export const formatDevelopmentTime = (
  seconds: number | null | undefined,
): string => (seconds == null ? EMPTY : formatClock(seconds));
