import type { NumberSourceValue } from "../../../entities/roast/number-source";

/**
 * Where a number came from, in plain words.
 *
 * The enum is how the engine records provenance; these are how it is said out
 * loud. "STARTING_GUESS" on screen is jargon, and jargon in a caveat is a
 * caveat nobody reads.
 */
export const SOURCE_LABEL: Record<string, string> = {
  STARTING_GUESS: "Starting guess",
  MACHINE_DEFAULT: "Machine default",
  COPIED_FROM_ROAST: "Copied from a roast",
  MEASURED: "Measured",
  ADJUSTED: "Adjusted",
  CALCULATED: "Calculated",
};

/**
 * Whether a value is arithmetic rather than an observation.
 *
 * CALCULATED IS NOT EVIDENCE. `177.6` is what you get by interpolating between
 * two guessed baselines: more decimal places than either input and not one degree
 * more trustworthy. Callers use this to add the caveat, never a success badge.
 */
export const sourceIsArithmetic = (source: NumberSourceValue | string): boolean =>
  source === "CALCULATED";
