import type { ResolvedStep } from "../../../entities/roast/resolve-plan";
import type { RoastEventValue } from "../../../entities/roast/step-trigger";
import { canonicalEventFor } from "../../../entities/roast/roast-event";
import type { RoastEvent, RoastMilestone } from "../../../shared/api/contracts";

/**
 * The active roast, as far as the UI is allowed to know it.
 *
 * THE ONE DISTINCTION THIS MODULE EXISTS TO HOLD:
 *
 *   MILESTONES are evidence. Someone watched the roast and said "now".
 *   THE GUIDE CURSOR is navigation. It is where the operator has scrolled the
 *   instruction sheet to, and it means nothing about the coffee.
 *
 * The application has no telemetry. It cannot know the physical stage a roast
 * is in, and it must never render as though it does. Everything below either
 * derives from a captured observation or is explicitly labelled as cursor
 * state.
 */

export const RUN_SHEET_MODES = [
  "DOCUMENT",
  "READY",
  "ACTIVE",
  "FINISHED",
] as const;
export type RunSheetMode = (typeof RUN_SHEET_MODES)[number];

/**
 * Which mode the sheet is in.
 *
 * Evaluated top-down, and only `READY` consults the UI flag — every other mode
 * is derived from captured events, so navigating away and back lands in the
 * same place. `READY` is pre-charge and holds no evidence, which is why losing
 * it to a refresh costs nothing.
 */
export const runSheetMode = (
  events: readonly RoastEvent[],
  startedInUi: boolean,
): RunSheetMode => {
  const activeEvents = events.filter(
    (event) => event.captureSource !== "LEGACY_UNVERIFIED",
  );
  if (activeEvents.some((e) => e.milestone === "DROP" || e.milestone === "ABORT"))
    return "FINISHED";
  if (activeEvents.some((e) => e.milestone === "CHARGE")) return "ACTIVE";
  return startedInUi ? "READY" : "DOCUMENT";
};

export const eventFor = (
  events: readonly RoastEvent[],
  milestone: RoastMilestone,
): RoastEvent | null =>
  canonicalEventFor(
    events.filter((event) => event.captureSource !== "LEGACY_UNVERIFIED"),
    milestone,
  );

/**
 * Seconds since charge.
 *
 * Null before charge — NOT zero. There is no elapsed time before there is a
 * charge to measure from, and rendering `0:00` would claim a roast had started.
 *
 * Derived from the PERSISTED charge event rather than from a timer started in
 * a component, which is what lets the clock survive leaving the sheet and
 * coming back. Never negative: a clock skew must not read as time before zero.
 */
export const elapsedSeconds = (
  events: readonly RoastEvent[],
  nowMs: number,
): number | null => {
  const charge = eventFor(events, "CHARGE");
  if (!charge || charge.occurredAt === null) return null;
  const chargeMs = Date.parse(charge.occurredAt);
  if (!Number.isFinite(chargeMs)) return null;
  return Math.max(0, Math.floor((nowMs - chargeMs) / 1000));
};

/**
 * Which milestones are available to press.
 *
 * Charge and abort are always live — a roast can be abandoned at preheat for a
 * wrong coffee. Everything else is measured FROM charge, so it waits for one.
 *
 * A milestone already captured is NOT offered again. One physical moment gets
 * one observation; a second press is a duplicate, not a correction, and
 * correcting belongs to the later edit path.
 */
export const milestoneAvailable = (
  events: readonly RoastEvent[],
  milestone: RoastMilestone,
): boolean => {
  if (
    events.some(
      (event) =>
        event.milestone === milestone &&
        event.initialCaptureSource === "CAPTURED_LIVE",
    )
  )
    return false;
  const mode = runSheetMode(events, true);
  if (mode === "FINISHED") return false;
  if (milestone === "CHARGE" || milestone === "ABORT") return true;
  return events.some(
    (event) =>
      event.captureSource !== "LEGACY_UNVERIFIED" &&
      event.milestone === "CHARGE",
  );
};

/**
 * The roast event a milestone corresponds to in a control sequence.
 *
 * Isolated first crack and abort map to NOTHING on purpose. There is no
 * authored step for the early pops — they are an observation the sheet does not
 * schedule — and an abort ends the sheet rather than moving through it.
 */
const SEQUENCE_EVENT: Partial<Record<RoastMilestone, RoastEventValue>> = {
  DRY_END: "DRY_END",
  FIRST_CRACK_START: "FIRST_CRACK_START",
  DROP: "DROP",
};

/**
 * Where a milestone would put the guide cursor, or null for "nowhere".
 *
 * Charge is matched on its clock trigger rather than on a roast event, because
 * charge IS the clock's zero and no `ROAST_EVENT` names it.
 */
export const guideTargetFor = (
  sequence: readonly ResolvedStep[],
  milestone: RoastMilestone,
): number | null => {
  if (milestone === "CHARGE") {
    const index = sequence.findIndex(
      (step) => step.trigger.kind === "TIME" && step.trigger.atSeconds.value === 0,
    );
    return index === -1 ? null : index;
  }

  const event = SEQUENCE_EVENT[milestone];
  if (!event) return null;
  const index = sequence.findIndex(
    (step) => step.trigger.kind === "ROAST_EVENT" && step.trigger.event === event,
  );
  return index === -1 ? null : index;
};

/**
 * Advance the cursor for a marked milestone. FORWARD ONLY.
 *
 * A milestone may pull the guide along to the part of the sequence it belongs
 * to, but it may never drag it backwards — an operator who has read ahead is
 * not corrected by the roast catching up. A milestone with no matching step
 * leaves the cursor exactly where it was.
 *
 * Rows the cursor skips past acquire NOTHING. There is no per-row state to
 * acquire, which is the structural reason the guide cannot become evidence: no
 * timestamp is fabricated for a step nobody marked.
 */
export const advanceGuideForMilestone = (
  sequence: readonly ResolvedStep[],
  milestone: RoastMilestone,
  current: number,
): number => {
  const target = guideTargetFor(sequence, milestone);
  return target === null ? current : Math.max(current, target);
};

/**
 * Where the cursor sits on a fresh mount.
 *
 * Re-derived from whichever milestones already exist, by the same forward-only
 * rule. It is a reconstruction of NAVIGATION, not of history — two operators
 * opening the same roast see the same cursor because they see the same
 * milestones, and neither reading is a claim about the coffee.
 */
export const initialGuideIndex = (
  sequence: readonly ResolvedStep[],
  events: readonly RoastEvent[],
): number =>
  events
    .filter((event) => event.captureSource !== "LEGACY_UNVERIFIED")
    .reduce(
    (index, event) => advanceGuideForMilestone(sequence, event.milestone, index),
    0,
  );

/** Step the cursor by hand. Creates nothing, sends nothing, records nothing. */
export const moveGuide = (
  current: number,
  delta: number,
  length: number,
): number => Math.min(Math.max(current + delta, 0), Math.max(length - 1, 0));
