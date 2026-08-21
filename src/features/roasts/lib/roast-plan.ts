import {
  addClockRanges,
  toRange,
  type TargetRange,
} from "../../../entities/measurement";
import {
  HEAT_TOLERANCE_META,
  type HeatToleranceValue,
} from "../../../entities/green-lot/heat-tolerance";
import {
  CUP_GOAL_META,
  DEFAULT_CUP_GOAL,
  type CupGoalValue,
} from "../../../entities/roast/cup-goal";

/**
 * Plan resolution — scaffold §6 applies here too.
 *
 * A roast may or may not have a saved plan: planning is optional and Skip is a
 * first-class action in quick entry. Everything downstream (the comparison
 * strip, the advisor) needs targets regardless, so an unplanned roast falls
 * back to its lot's heat-tolerance defaults and SAYS SO — the strip's hint line
 * reads "· lot default" rather than "· planned". Silently pretending an
 * unplanned roast had targets is the failure mode this function exists to
 * prevent.
 *
 * Defaults come from two independent sources:
 *   tolerance → charge, drying
 *   cup goal  → Maillard, development, ΔBT
 *
 * The first crack target is DERIVED (drying + Maillard) and never stored, so
 * editing either phase moves the window with it.
 */

export interface ResolvedPlan {
  heatTolerance: HeatToleranceValue;
  cupGoal: CupGoalValue;
  chargeTempC: TargetRange;
  drying: TargetRange;
  maillard: TargetRange;
  /** Derived: drying + Maillard. */
  firstCrackProjected: TargetRange;
  development: TargetRange;
  deltaBtC: TargetRange;
  /** False when these are the lot's defaults rather than a saved plan. */
  saved: boolean;
}

/** The shape a saved plan arrives in. Loose so the generated type can satisfy it. */
export interface SavedPlanFields {
  heatTolerance: HeatToleranceValue;
  cupGoal: CupGoalValue;
  chargeTempC: TargetRange;
  drying: TargetRange;
  maillard: TargetRange;
  development: TargetRange;
  deltaBtC: TargetRange;
}

/** Targets implied by a tolerance and goal, before any editing. */
export function planDefaults(
  heatTolerance: HeatToleranceValue,
  cupGoal: CupGoalValue = DEFAULT_CUP_GOAL,
): SavedPlanFields {
  const tolerance = HEAT_TOLERANCE_META[heatTolerance];
  const goal = CUP_GOAL_META[cupGoal];
  return {
    heatTolerance,
    cupGoal,
    chargeTempC: toRange(tolerance.chargeRange),
    drying: toRange(tolerance.dryingRange),
    maillard: toRange(goal.maillardRange),
    development: toRange(goal.developmentRange),
    deltaBtC: toRange(goal.deltaBtRange),
  };
}

/**
 * A fresh plan draft for a lot — what the plan step opens on.
 *
 * The tolerance is pre-selected from the lot but stays overridable: the lot's
 * filing is a starting guess, and the whole point of the "Re-check bean
 * hardness" worklist panel is that it is sometimes wrong.
 */
export const newPlanDraft = (
  lotTolerance: HeatToleranceValue,
): SavedPlanFields => planDefaults(lotTolerance, DEFAULT_CUP_GOAL);

/**
 * Resolve the targets a roast is judged against.
 *
 * `saved` is the roast's own plan if it has one; `lotTolerance` is the lot's
 * current filing, used only as a fallback. A saved plan is a SNAPSHOT — it
 * carries its own tolerance, so re-filing the lot later does not retroactively
 * rewrite what was planned.
 */
export function resolvePlan(
  saved: SavedPlanFields | null | undefined,
  lotTolerance: HeatToleranceValue,
): ResolvedPlan {
  const base = saved ?? planDefaults(lotTolerance);
  const firstCrackProjected = addClockRanges(base.drying, base.maillard);
  return {
    ...base,
    // Unparseable phase text cannot produce a window; fall back to drying so
    // the strip renders "not logged" rather than crashing on a bad range.
    firstCrackProjected: firstCrackProjected ?? base.drying,
    saved: saved != null,
  };
}
