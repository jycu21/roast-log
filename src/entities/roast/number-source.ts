/**
 * Where a number came from.
 *
 * Six kinds, because a value with no stated origin reads as a fact whether or
 * not it is one. The enum never reaches the screen — NUMBER_SOURCE_LABEL does.
 *
 * Sourced<T> keeps a value and its origin together. Separating them is how a
 * label rots: the number gets copied and the source stays behind. Every batch
 * profile field is a Sourced<T> so one profile can hold a calibrated dry end
 * beside an unconfirmed charge — calibration promotes one field at a time.
 */
export const NUMBER_SOURCES = [
  "MACHINE_DEFAULT",
  "STARTING_GUESS",
  "COPIED_FROM_ROAST",
  "MEASURED",
  "ADJUSTED",
  "CALCULATED",
] as const;

export type NumberSourceValue = (typeof NUMBER_SOURCES)[number];

export const NUMBER_SOURCE_LABEL: Record<NumberSourceValue, string> = {
  MACHINE_DEFAULT: "Machine default",
  STARTING_GUESS: "Starting guess · not yet confirmed on this machine",
  COPIED_FROM_ROAST: "Copied from a past roast",
  MEASURED: "Measured on this roast",
  ADJUSTED: "Adjusted by hand",
  CALCULATED: "Worked out from your other numbers",
};

export interface Sourced<T> {
  value: T | null;
  source: NumberSourceValue;
}

export const sourced = <T>(
  value: T | null,
  source: NumberSourceValue,
): Sourced<T> => ({ value, source });

/** The weakest label wins. A chain is only as good as its softest link. */
export const weakestSource = (
  sources: readonly NumberSourceValue[],
): NumberSourceValue =>
  sources.includes("STARTING_GUESS") ? "STARTING_GUESS" : "CALCULATED";
