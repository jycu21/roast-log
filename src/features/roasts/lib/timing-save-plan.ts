/**
 * WHAT A SAVE CAN HONESTLY DO TO A ROAST'S TIMING, DECIDED BEFORE IT DOES ANY OF IT.
 *
 * First crack and drop are OBSERVATIONS, not fields. They live as events, and
 * an event is anchored to a moment — which is why writing one needs the
 * absolute time the roast was charged. A roast whose timing arrived as legacy
 * numbers has no CHARGE observation at all, and never can: there has only ever
 * been a legacy charge TEMPERATURE, never a charge TIME, so there is nothing
 * factual to derive one from.
 *
 * The old code discovered that halfway through saving, by throwing. Everything
 * the operator had also changed — the status, the weights — went down with it,
 * because the throw happened before the roast itself was patched.
 *
 * So the decision is made HERE, up front, on plain data and with no side
 * effects. The caller learns which timing operations are possible before it
 * mutates anything, which is what lets an impossible first-crack replacement
 * stop being fatal to a status change it has nothing to do with.
 *
 * WHAT THIS DELIBERATELY WILL NOT DO. It never invents a CHARGE, never invents
 * an `occurredAt`, and never reaches for LEGACY_UNVERIFIED as a way round the
 * rule — that classification is migration-only and stays that way. An
 * unanchored offset is refused and reported, because a fabricated moment is
 * worse than a missing one: it looks like something somebody observed.
 */

export type TimingFieldKey = "firstCrackSeconds" | "dropSeconds";
export type TimingMilestone = "FIRST_CRACK_START" | "DROP";

/** The stored observation a timing field currently stands for, if any. */
export interface TimingExistingEvent {
  id: string;
  atSeconds: number | null;
  captureSource: string;
}

export interface TimingEdit {
  key: TimingFieldKey;
  milestone: TimingMilestone;
  /** How the field is named on screen, so a refusal can name it back. */
  label: string;
  /** Whether the operator touched it AND moved it away from storage. */
  changed: boolean;
  /** What they want it to be; null means they cleared it. */
  desired: number | null;
  existing: TimingExistingEvent | null;
}

export type TimingOperation =
  | { edit: TimingEdit; kind: "UNCHANGED" }
  /** Removing an offset asserts nothing, so it needs no charge to stand on. */
  | { edit: TimingEdit; kind: "RETRACT"; eventId: string }
  | {
      edit: TimingEdit;
      kind: "REPLACE";
      seconds: number;
      /** The moment to write, already anchored to a real observed charge. */
      occurredAt: string;
      /**
       * A legacy offset is REPLACED rather than corrected: correcting it would
       * carry its unverified classification onto a value somebody just stated.
       */
      correctEventId: string | null;
    }
  | { edit: TimingEdit; kind: "REFUSED_NO_CHARGE"; seconds: number };

/**
 * Classify every timing edit against the evidence actually available.
 *
 * `chargeOccurredAt` is the absolute moment CHARGE was observed, or null when
 * nobody observed one. It is the single input that decides whether an offset
 * can become a moment.
 */
export const planTimingSave = (
  edits: readonly TimingEdit[],
  chargeOccurredAt: string | null,
): readonly TimingOperation[] =>
  edits.map((edit): TimingOperation => {
    if (!edit.changed) return { edit, kind: "UNCHANGED" };

    // Already what it is. The old sync guarded this too; keeping it means a
    // no-op edit never reaches the charge question at all.
    if (edit.desired !== null && edit.desired === edit.existing?.atSeconds)
      return { edit, kind: "UNCHANGED" };

    if (edit.desired === null)
      return edit.existing
        ? { edit, kind: "RETRACT", eventId: edit.existing.id }
        : { edit, kind: "UNCHANGED" };

    if (chargeOccurredAt === null)
      return { edit, kind: "REFUSED_NO_CHARGE", seconds: edit.desired };

    return {
      edit,
      kind: "REPLACE",
      seconds: edit.desired,
      occurredAt: new Date(
        Date.parse(chargeOccurredAt) + edit.desired * 1000,
      ).toISOString(),
      correctEventId:
        edit.existing && edit.existing.captureSource !== "LEGACY_UNVERIFIED"
          ? edit.existing.id
          : null,
    };
  });

export const refusedTimings = (
  operations: readonly TimingOperation[],
): readonly TimingOperation[] =>
  operations.filter((operation) => operation.kind === "REFUSED_NO_CHARGE");

/** Shown at the control before anything is typed: what this field will need. */
export const TIMING_NEEDS_CHARGE_HINT =
  "Requires an observed Charge to replace this timing.";

/**
 * Shown at the control once a value HAS been entered that cannot be anchored.
 *
 * This is the sentence that matters, and it is said at the moment it matters:
 * while the operator is looking at the number they just typed, before they
 * press Save. A notice after the fact competes with a dialog that has closed
 * and a form that has moved on.
 */
export const TIMING_WILL_NOT_SAVE_HINT =
  "Won't be saved: this roast has no observed Charge time.";
