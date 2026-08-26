import {
  formatRange,
  parseRange,
} from "../../../entities/measurement";
import type { BiasValue, MachineBatchProfile } from "../../../entities/roast/batch-profile";
import { DEFAULT_CUP_GOAL, type CupGoalValue } from "../../../entities/roast/cup-goal";
import type { ResolvePlanResponse } from "../../../shared/api/contracts";
import { formatClock } from "../../../entities/measurement";
import { planDefaults, type SavedPlanFields } from "./roast-plan";

/**
 * The draft holds each range as the RAW STRING the user is typing, not as
 * parsed bounds.
 *
 * This is the whole reason entities/measurement/range.ts keeps ranges as text.
 * A controlled input whose value round-trips through parse → format reformats
 * itself between keystrokes: type "3" into a Maillard box backed by bounds and
 * it becomes "3–3" before the second character lands. Parsing happens once, at
 * save.
 */
export interface PlanDraft {
  /**
   * Which machine, and which of ITS batch profiles.
   *
   * The profile id is the identity everything downstream uses. Nothing is
   * handed a batch size and left to go and find the profile again: two machines
   * may both have one at 600 g, and 598 g on the scale is not a profile at all.
   */
  machineId: string | null;
  machineBatchProfileId: string | null;
  chargeBias: BiasValue;
  cupGoal: CupGoalValue;
  chargeTempC: string;
  drying: string;
  maillard: string;
  development: string;
  deltaBtC: string;
  referenceRoastId: string | null;
}

/**
 * An EMPTY draft. There are no numbers yet, and there cannot be: every one of
 * them belongs to a batch profile the roaster has not chosen.
 *
 * The old draft opened pre-filled from the lot's heat tolerance, which is
 * exactly the thing that made the numbers look like properties of the coffee.
 */
export const newPlanDraft = (lastUsedMachineId: string | null = null): PlanDraft => {
  return {
    // The machine may default from last use; the batch profile may not.
    // Choosing 800 g when the roaster meant 1000 g contaminates the evidence
    // pool far more seriously than defaulting to the usual drum.
    machineId: lastUsedMachineId,
    machineBatchProfileId: null,
    chargeBias: "STANDARD",
    cupGoal: DEFAULT_CUP_GOAL,
    chargeTempC: "",
    drying: "",
    maillard: "",
    development: "",
    deltaBtC: "",
    referenceRoastId: null,
  };
};

/**
 * Fill a draft from the profile the roaster just chose.
 *
 * Called when the batch profile changes, which is also when everything decided
 * against the previous one is cleared — see machine-selection.
 */
export const withProfileDefaults = (
  draft: PlanDraft,
  profile: MachineBatchProfile,
): PlanDraft => {
  const defaults = planDefaults(profile, draft.chargeBias, draft.cupGoal);
  // The profile holds ONE charge target per bias, so it renders as one number.
  // "211–211" would read as a window the profile never claimed.
  const charge = defaults.chargeTempC;
  return {
    ...draft,
    chargeTempC:
      charge.low === charge.high ? charge.low : formatRange(charge),
    drying: formatRange(defaults.drying),
    maillard: formatRange(defaults.maillard),
    development: formatRange(defaults.development),
    deltaBtC: formatRange(defaults.deltaBtC),
  };
};

/** Clear every value supplied by a resolved plan while keeping user context. */
export const withoutResolvedPlan = (draft: PlanDraft): PlanDraft => ({
  ...draft,
  chargeTempC: "",
  drying: "",
  maillard: "",
  development: "",
  deltaBtC: "",
  referenceRoastId: null,
});

const clockWindow = (range: { min: number; max: number } | null): string =>
  range ? `${formatClock(range.min)}–${formatClock(range.max)}` : "";

const numericWindow = (range: { min: number; max: number } | null): string =>
  range ? `${range.min}–${range.max}` : "";

/**
 * Project the immutable REST snapshot into the editable legacy form fields.
 *
 * This is display mapping only. It never resolves profile values locally; the
 * semantic sequence, cues, targets and decision record remain on `response`.
 */
export const withResolvedPlan = (
  draft: PlanDraft,
  response: ResolvePlanResponse,
): PlanDraft => {
  const resolved = response.resolvedPlan;
  if (!resolved) return withoutResolvedPlan(draft);
  return {
    ...draft,
    cupGoal: response.cupGoal,
    chargeBias: response.decision.finalChargeBias ?? draft.chargeBias,
    chargeTempC: String(resolved.resolvedCharge.value),
    drying: clockWindow(resolved.resolvedTargets.dryingSeconds),
    maillard: clockWindow(resolved.resolvedTargets.maillardSeconds),
    development: clockWindow(resolved.resolvedTargets.developmentSeconds),
    deltaBtC: numericWindow(resolved.resolvedTargets.deltaBtC),
    referenceRoastId: response.sameLotPlanBasis?.sourceRoastId ?? null,
  };
};

/**
 * Parse a draft back into bounds for the mutation. Unparseable text falls back
 * to the profile/goal default rather than blocking the save — a half-typed
 * range should not trap the user in the form.
 */
export function draftToPlan(
  draft: PlanDraft,
  profile: MachineBatchProfile,
): SavedPlanFields {
  const defaults = planDefaults(profile, draft.chargeBias, draft.cupGoal);
  return {
    chargeBias: draft.chargeBias,
    cupGoal: draft.cupGoal,
    chargeTempC: parseRange(draft.chargeTempC) ?? defaults.chargeTempC,
    drying: parseRange(draft.drying) ?? defaults.drying,
    maillard: parseRange(draft.maillard) ?? defaults.maillard,
    development: parseRange(draft.development) ?? defaults.development,
    deltaBtC: parseRange(draft.deltaBtC) ?? defaults.deltaBtC,
  };
}
