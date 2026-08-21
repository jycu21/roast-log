/**
 * Heat tolerance — how much charge heat a coffee takes.
 *
 * Hand-written rather than imported from src/gql for the same reason as
 * entities/roast/status.ts: entities/ sits below the generated layer (§2), and
 * this table carries display and default-value decisions the schema has no
 * opinion about. The values are asserted against the generated enum in
 * features/green-lots, so drift fails typecheck.
 *
 * NOTE ON NAMING. Earlier drafts of the design called this "bean hardness"
 * with values Hard / Standard / Soft, and an even earlier one used families
 * A / B / C. The current design canvas labels the options High / Medium / Low
 * and the project's own context document is out of date on this point — the
 * markup is authoritative. Do not reintroduce the old vocabulary.
 *
 * The charge consequence is always shown on the option itself ("High · 213°C"),
 * because the number is the whole reason the choice matters.
 */

export const HEAT_TOLERANCES = ["HIGH", "MEDIUM", "LOW"] as const;

export type HeatToleranceValue = (typeof HEAT_TOLERANCES)[number];

export const CONFIDENCES = ["HIGH", "MEDIUM", "LOW"] as const;

export type ConfidenceValue = (typeof CONFIDENCES)[number];

export interface ToleranceMeta {
  label: string;
  /** Centre charge temperature in °C — the consequence shown on the option. */
  chargeTempC: number;
  /** "High · 213°C" — the option chip in the lot editor. */
  chip: string;
  /** "213°" — the compact form used in the plan's phase-targets table. */
  planChip: string;
  /** Default charge range for a plan, as authored. */
  chargeRange: readonly [string, string];
  /** Default drying range for a plan, as authored. */
  dryingRange: readonly [string, string];
}

/**
 * Tolerance sets charge and drying ONLY. Maillard, development and ΔBT come
 * from the cup goal — see entities/roast/cup-goal.ts. The split is deliberate:
 * the coffee decides how much heat it takes, the roaster decides what to do
 * with it.
 */
export const HEAT_TOLERANCE_META: Record<HeatToleranceValue, ToleranceMeta> = {
  HIGH: {
    label: "High",
    chargeTempC: 213,
    chip: "High · 213°C",
    planChip: "213°",
    chargeRange: ["212", "214"],
    dryingRange: ["5:00", "5:20"],
  },
  MEDIUM: {
    label: "Medium",
    chargeTempC: 211,
    chip: "Medium · 211°C",
    planChip: "211°",
    chargeRange: ["210", "212"],
    dryingRange: ["5:15", "5:35"],
  },
  LOW: {
    label: "Low",
    chargeTempC: 209,
    chip: "Low · 209°C",
    planChip: "209°",
    chargeRange: ["208", "210"],
    dryingRange: ["5:30", "5:50"],
  },
};

export const CONFIDENCE_LABEL: Record<ConfidenceValue, string> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

/** The rule of thumb shown in the tolerance field's (i) panel. */
export const HEAT_TOLERANCE_TIP =
  "How much charge heat this coffee takes. Dense, fresh, washed = High. " +
  "Wet-hulled, older, or low-density = Low. Unsure = Medium.";
