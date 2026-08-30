import { formatClock, formatRange, type TargetRange } from "../../../entities/measurement";
import { canonicalEventFor } from "../../../entities/roast/roast-event";
import type { RoastEvent } from "../../../shared/api/contracts";

/**
 * What was planned, beside what actually happened.
 *
 * THREE RULES, and every one of them is about not saying more than is known.
 *
 * 1. AN ACTUAL EXISTS OR IT DOES NOT. Every value below is computed from what
 *    somebody actually wrote down. Nothing is interpolated, nothing is inferred
 *    from a neighbouring phase, and a missing dry end does not become a
 *    plausible number derived from drying's target. Missing stays missing.
 *
 *    "Wrote down" includes the roast's OWN STORED FIELDS, not only its events.
 *    A dry end typed into Roast details is a real thing the operator recorded;
 *    it simply lives as a number on the roast rather than as an observation,
 *    because dry end has never been an event. Reading events alone made this
 *    table announce "no dry end recorded" about a value sitting in the
 *    database — a worse lie than the one rule 1 exists to prevent.
 *
 * 2. DIFFERENT FROM PLAN IS NOT BAD. There is no verdict field here, no
 *    pass/fail, and deliberately no colour. A roast can leave its window for
 *    good reasons, and a red cell would call that a defect on the operator's
 *    behalf.
 *
 * 3. THE PLAN IS THE STORED SNAPSHOT. It arrives from the roast's own saved
 *    plan and is never re-resolved against today's profile — calibrating a
 *    profile must not silently rewrite what a past roast was aiming at.
 */

export interface PlanVsActualRow {
  label: string;
  /** As the plan authored it. Empty when the plan held no target. */
  plan: string;
  /**
   * Derived from captured events or measurements. Null when it genuinely
   * cannot be worked out — NOT a zero, and NOT an estimate.
   */
  actual: string | null;
  /**
   * Why there is no actual, for the one reader who wonders. Null when there
   * is one.
   */
  missingBecause: string | null;
}

/**
 * Timings the roast holds as plain fields rather than as observations.
 *
 * An EVENT STILL WINS where one exists: an observation carries a capture source
 * and a correction history, and a scalar carries neither. This is a fallback
 * for the roasts that have no observation at all, not a second opinion about
 * the ones that do.
 */
export interface StoredTimings {
  dryEndSeconds: number | null;
}

interface PlanTargets {
  drying?: TargetRange | null;
  maillard?: TargetRange | null;
  firstCrackProjected?: TargetRange | null;
  development?: TargetRange | null;
  deltaBtC?: TargetRange | null;
}

const at = (events: readonly RoastEvent[], milestone: "DRY_END" | "FIRST_CRACK_START" | "DROP") =>
  canonicalEventFor(events, milestone)?.atSeconds ?? null;

/** The first temperature reading on an event, if anyone wrote one down. */
const temperatureOn = (
  events: readonly RoastEvent[],
  milestone: "FIRST_CRACK_START" | "DROP",
): number | null => {
  const event = canonicalEventFor(events, milestone);
  const reading = event?.observations[0];
  return reading ? reading.value : null;
};

const planText = (range: TargetRange | null | undefined): string =>
  range ? formatRange(range) : "";

export const planVsActual = (
  plan: PlanTargets | null,
  events: readonly RoastEvent[],
  stored: StoredTimings | null = null,
): readonly PlanVsActualRow[] => {
  // Observation first, stored field second, nothing third.
  const dryEnd = at(events, "DRY_END") ?? stored?.dryEndSeconds ?? null;
  const firstCrack = at(events, "FIRST_CRACK_START");
  const drop = at(events, "DROP");
  const firstCrackTemp = temperatureOn(events, "FIRST_CRACK_START");
  const dropTemp = temperatureOn(events, "DROP");

  // Each phase needs BOTH of its bounding events. One of the two missing means
  // the phase length is unknown, not that it was zero.
  const maillard =
    dryEnd !== null && firstCrack !== null ? firstCrack - dryEnd : null;
  const development =
    firstCrack !== null && drop !== null ? drop - firstCrack : null;
  const deltaBt =
    firstCrackTemp !== null && dropTemp !== null
      ? dropTemp - firstCrackTemp
      : null;

  return [
    {
      label: "Drying",
      plan: planText(plan?.drying),
      actual: dryEnd === null ? null : formatClock(dryEnd),
      missingBecause: dryEnd === null ? "no dry end recorded" : null,
    },
    {
      label: "Maillard",
      plan: planText(plan?.maillard),
      actual: maillard === null ? null : formatClock(maillard),
      missingBecause:
        maillard === null
          ? dryEnd === null && firstCrack === null
            ? "no dry end or first crack recorded"
            : dryEnd === null
              ? "no dry end recorded"
              : "no sustained first crack recorded"
          : null,
    },
    {
      label: "First crack",
      plan: planText(plan?.firstCrackProjected),
      actual: firstCrack === null ? null : formatClock(firstCrack),
      missingBecause:
        firstCrack === null ? "no sustained first crack recorded" : null,
    },
    {
      label: "Development",
      plan: planText(plan?.development),
      actual: development === null ? null : formatClock(development),
      missingBecause:
        development === null
          ? firstCrack === null
            ? "no sustained first crack recorded"
            : "no drop recorded"
          : null,
    },
    {
      label: "ΔBT",
      plan: planText(plan?.deltaBtC),
      // One decimal: it is a difference between two readings someone took, not
      // an interpolation, so its precision is theirs.
      actual: deltaBt === null ? null : `${deltaBt.toFixed(1)}°C`,
      missingBecause:
        deltaBt === null ? "no bead temperature recorded at both ends" : null,
    },
  ];
};

/** True when nothing at all could be derived — the whole table is empty. */
export const hasAnyActual = (rows: readonly PlanVsActualRow[]): boolean =>
  rows.some((row) => row.actual !== null);
