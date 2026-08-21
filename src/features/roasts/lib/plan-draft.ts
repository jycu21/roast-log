import {
  formatRange,
  parseRange,
} from "../../../entities/measurement";
import type { HeatToleranceValue } from "../../../entities/green-lot/heat-tolerance";
import type { CupGoalValue } from "../../../entities/roast/cup-goal";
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
  heatTolerance: HeatToleranceValue;
  cupGoal: CupGoalValue;
  chargeTempC: string;
  drying: string;
  maillard: string;
  development: string;
  deltaBtC: string;
  referenceRoastId: string | null;
}

export const newPlanDraft = (lotTolerance: HeatToleranceValue): PlanDraft => {
  const defaults = planDefaults(lotTolerance);
  return {
    heatTolerance: defaults.heatTolerance,
    cupGoal: defaults.cupGoal,
    chargeTempC: formatRange(defaults.chargeTempC),
    drying: formatRange(defaults.drying),
    maillard: formatRange(defaults.maillard),
    development: formatRange(defaults.development),
    deltaBtC: formatRange(defaults.deltaBtC),
    referenceRoastId: null,
  };
};

/**
 * Parse a draft back into bounds for the mutation. Unparseable text falls back
 * to the tolerance/goal default rather than blocking the save — a half-typed
 * range should not trap the user in the form.
 */
export function draftToPlan(draft: PlanDraft): SavedPlanFields {
  const defaults = planDefaults(draft.heatTolerance, draft.cupGoal);
  return {
    heatTolerance: draft.heatTolerance,
    cupGoal: draft.cupGoal,
    chargeTempC: parseRange(draft.chargeTempC) ?? defaults.chargeTempC,
    drying: parseRange(draft.drying) ?? defaults.drying,
    maillard: parseRange(draft.maillard) ?? defaults.maillard,
    development: parseRange(draft.development) ?? defaults.development,
    deltaBtC: parseRange(draft.deltaBtC) ?? defaults.deltaBtC,
  };
}

