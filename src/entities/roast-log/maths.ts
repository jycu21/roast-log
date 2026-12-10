/**
 * The roast log's plain maths. Every number the screens show that is not typed
 * in comes from one of these.
 */

/** Development time ratio, as a fraction: (drop - FC) / drop. Times in seconds. */
export const dtr = (
  firstCrackSeconds: number | null,
  dropSeconds: number | null,
): number | null => {
  if (firstCrackSeconds === null || dropSeconds === null) return null;
  if (dropSeconds <= 0 || dropSeconds <= firstCrackSeconds) return null;
  return (dropSeconds - firstCrackSeconds) / dropSeconds;
};

/** Weight loss, as a fraction: (charge - roasted) / charge. Weights in grams. */
export const weightLoss = (
  chargeGrams: number | null,
  roastedGrams: number | null,
): number | null => {
  if (chargeGrams === null || roastedGrams === null || chargeGrams <= 0) return null;
  return (chargeGrams - roastedGrams) / chargeGrams;
};

const DAY_MS = 86_400_000;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

const calendarDay = (value: string): number => {
  const match = ISO_DATE.exec(value);
  if (!match) throw new RangeError(`Not an ISO date: ${value}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS;
};

/** Days from roast to cupping, by calendar date. Dates as ISO strings. */
export const restDays = (
  roastDate: string | null,
  cuppingDate: string | null,
): number | null => {
  if (roastDate === null || cuppingDate === null) return null;
  return calendarDay(cuppingDate) - calendarDay(roastDate);
};

/**
 * Green stock: received minus every charge roasted from the lot. Null when the
 * lot's weight is not tracked. A charge nobody weighed takes nothing off.
 */
export const stockGrams = (
  receivedGrams: number | null,
  chargeGrams: readonly (number | null)[],
): number | null => {
  if (receivedGrams === null) return null;
  return chargeGrams.reduce<number>((left, charge) => left - (charge ?? 0), receivedGrams);
};

export const SCA_104_ATTRIBUTE_COUNT = 8;
export const SCA_104_MIN = 1;
export const SCA_104_MAX = 9;
export const NON_UNIFORM_CUP_PENALTY = 2;
export const DEFECTIVE_CUP_PENALTY = 4;

export interface Sca104Result {
  sum: number;
  /** Before rounding. Shown in the working line. */
  raw: number;
  /** Rounded to the nearest 0.25. */
  score: number;
}

/**
 * SCA-104 affective score: 0.65625 x sum + 52.75, less 2 per non-uniform cup
 * and 4 per defective cup, rounded to the nearest 0.25.
 */
export const sca104Score = (
  attributes: readonly number[],
  cups: { nonUniform?: number; defective?: number } = {},
): Sca104Result => {
  if (attributes.length !== SCA_104_ATTRIBUTE_COUNT)
    throw new RangeError(`SCA-104 needs ${SCA_104_ATTRIBUTE_COUNT} attribute scores.`);
  for (const value of attributes)
    if (!Number.isInteger(value) || value < SCA_104_MIN || value > SCA_104_MAX)
      throw new RangeError("SCA-104 attribute scores are whole numbers from 1 to 9.");
  const sum = attributes.reduce((total, value) => total + value, 0);
  const raw =
    0.65625 * sum +
    52.75 -
    NON_UNIFORM_CUP_PENALTY * (cups.nonUniform ?? 0) -
    DEFECTIVE_CUP_PENALTY * (cups.defective ?? 0);
  return { sum, raw, score: Math.round(raw * 4) / 4 };
};

export const GRID_BAR_SQUARES = 20;

/** Filled squares in a 20-square bar: round(pct / 5). */
export const filledSquares = (pct: number): number =>
  Math.max(0, Math.min(GRID_BAR_SQUARES, Math.round(pct / 5)));

export const PANEL_WIDTH_DEFAULT = 480;
export const PANEL_WIDTH_MIN = 320;
export const PANEL_WIDTH_MAX = 760;

export const clampPanelWidth = (width: number): number =>
  Math.max(PANEL_WIDTH_MIN, Math.min(PANEL_WIDTH_MAX, Math.round(width)));
