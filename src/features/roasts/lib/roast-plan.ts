import {
  addClockRanges,
  type TargetRange,
} from "../../../entities/measurement";
import { formatClock } from "../../../entities/measurement/duration";
import type {
  BiasValue,
  MachineBatchProfile,
  Range,
} from "../../../entities/roast/batch-profile";
import {
  CUP_GOAL_OFFSETS,
  DEFAULT_CUP_GOAL,
  type CupGoalValue,
} from "../../../entities/roast/cup-goal";
import { roastTargetBaselineFromProfile } from "../../../entities/roast/roast-target";

/**
 * Plan resolution — scaffold §6 applies here too.
 *
 * A roast may or may not have a saved plan: planning is optional and Skip is a
 * first-class action in quick entry. Everything downstream (the comparison
 * strip, the advisor) needs targets regardless, so an unplanned roast falls
 * back to its BATCH PROFILE's own numbers and SAYS SO — the strip's hint line
 * reads "· profile default" rather than "· planned". Silently pretending an
 * unplanned roast had targets is the failure mode this function exists to
 * prevent.
 *
 * EVERY NUMBER COMES FROM THE PROFILE. There is no heat-tolerance table and no
 * fallback to one: a roast whose profile was never recorded gets NO targets
 * rather than targets borrowed from a classification nobody should have been
 * asked for.
 *
 *   profile      charge, drying, Maillard, development, ΔBT
 *   charge bias  which of the profile's three charge targets
 *   cup goal     OFFSETS onto Maillard, development and ΔBT — never drying
 *
 * The first crack target is DERIVED (drying + Maillard) and never stored, so
 * editing either phase moves the window with it.
 */

/** Profile ranges are seconds; plan targets are clock text the user edits. */
const clockRange = (range: Range | null): TargetRange =>
  range == null
    ? { low: "", high: "" }
    : { low: formatClock(range.min), high: formatClock(range.max) };

const plainRange = (range: Range | null): TargetRange =>
  range == null ? { low: "", high: "" } : { low: String(range.min), high: String(range.max) };

const offsetBy = (base: Range | null, offset: Range | null): Range | null =>
  base == null || offset == null
    ? null
    : { min: base.min + offset.min, max: base.max + offset.max };

export interface ResolvedPlan {
  chargeBias: BiasValue;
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
  chargeBias: BiasValue;
  cupGoal: CupGoalValue;
  chargeTempC: TargetRange;
  drying: TargetRange;
  maillard: TargetRange;
  development: TargetRange;
  deltaBtC: TargetRange;
}

/** Targets implied by a profile, a charge bias and a goal, before any editing. */
export function planDefaults(
  profile: MachineBatchProfile,
  chargeBias: BiasValue = "STANDARD",
  cupGoal: CupGoalValue = DEFAULT_CUP_GOAL,
): SavedPlanFields {
  const offsets = CUP_GOAL_OFFSETS[cupGoal];
  const roastTarget = roastTargetBaselineFromProfile(profile);
  const charge = profile.charge[chargeBias].value;
  return {
    chargeBias,
    cupGoal,
    // One number, not a range: the profile holds a single target per bias, and
    // widening it into a window here would invent a tolerance nobody set.
    chargeTempC: charge
      ? { low: String(charge.value), high: String(charge.value) }
      : { low: "", high: "" },
    // Drying takes no cup-goal offset — no goal claims to move it.
    drying: clockRange(profile.dryingSeconds.value),
    maillard: clockRange(offsetBy(profile.maillardSeconds.value, offsets.maillardSeconds.value)),
    development: clockRange(offsetBy(roastTarget.developmentSeconds.value, offsets.developmentSeconds.value)),
    deltaBtC: plainRange(offsetBy(roastTarget.deltaBtC.value, offsets.deltaBtC.value)),
  };
}

/** A fresh plan draft — what the plan step opens on once a profile is chosen. */
export const newPlanDraft = (profile: MachineBatchProfile): SavedPlanFields =>
  planDefaults(profile, "STANDARD", DEFAULT_CUP_GOAL);

/**
 * Resolve the targets a roast is judged against.
 *
 * `saved` is the roast's own plan if it has one; `profile` is the batch profile
 * it ran on, used only as a fallback. A saved plan is a SNAPSHOT — it carries
 * its own bias and goal, so calibrating the profile later does not
 * retroactively rewrite what was planned.
 *
 * NULL when there is neither. A roast with no plan and no recorded profile has
 * no targets, and inventing some would be the failure this whole design exists
 * to prevent.
 */
export function resolvePlan(
  saved: SavedPlanFields | null | undefined,
  profile: MachineBatchProfile | null,
): ResolvedPlan | null {
  if (!saved && !profile) return null;
  const base = saved ?? planDefaults(profile!);
  const firstCrackProjected = addClockRanges(base.drying, base.maillard);
  return {
    ...base,
    // Unparseable phase text cannot produce a window; fall back to drying so
    // the strip renders "not logged" rather than crashing on a bad range.
    firstCrackProjected: firstCrackProjected ?? base.drying,
    saved: saved != null,
  };
}
