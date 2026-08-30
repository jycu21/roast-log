/**
 * WHAT A SAVE DOES TO A ROAST'S TIMING, DECIDED BEFORE IT DOES ANY OF IT.
 *
 * First crack and drop are OBSERVATIONS, not fields — and there are two honest
 * ways to observe one.
 *
 *   A WALL-CLOCK observation knows the moment it happened. Its offset from
 *   charge is the server's arithmetic, and it needs an observed CHARGE to
 *   subtract from.
 *
 *   An ELAPSED observation knows only "9:05 after charge". That is what a
 *   roaster's display actually shows, and it is a complete fact on its own.
 *   Nobody writes down that they charged at 14:37:22, and requiring them to
 *   before their first crack could be recorded did not make the record more
 *   truthful — it made a true observation unrecordable.
 *
 * The decision is made HERE, up front, on plain data and with no side effects,
 * so the caller knows every operation before it performs any. That is what lets
 * a timing failure stop being fatal to the status change beside it.
 *
 * WHAT THIS STILL WILL NOT DO. It never invents a CHARGE, never invents an
 * `occurredAt`, and never reaches for LEGACY_UNVERIFIED as a shortcut for
 * something somebody just typed — that classification stays migration-only. An
 * elapsed offset is stored AS an elapsed offset, not anchored to a fabricated
 * moment, because a moment nobody observed looks exactly like one somebody did.
 */

export type TimingFieldKey = "firstCrackSeconds" | "dropSeconds";
export type TimingMilestone = "FIRST_CRACK_START" | "DROP";

/** The stored observation a timing field currently stands for, if any. */
export interface TimingExistingEvent {
  id: string;
  atSeconds: number | null;
  captureSource: string;
  /** Null when the observation is elapsed-only or legacy. */
  occurredAt: string | null;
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
  /**
   * An offset the operator stated, stored as exactly that. No wall-clock time
   * is invented for it, and none is needed to hold it.
   */
  | {
      edit: TimingEdit;
      kind: "REPLACE_ELAPSED";
      seconds: number;
      /** Set when an existing elapsed observation can be corrected in place. */
      correctEventId: string | null;
    };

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

    /**
     * NO OBSERVED CHARGE IS NO LONGER A REFUSAL.
     *
     * "First crack came 9:05 after charge" is a fact on its own, and the event
     * model now stores it as one. What it is NOT is a wall-clock observation,
     * so it goes in as an elapsed offset with no `occurredAt` at all rather
     * than being anchored to a moment that would have to be invented first.
     */
    if (chargeOccurredAt === null)
      return {
        edit,
        kind: "REPLACE_ELAPSED",
        seconds: edit.desired,
        correctEventId:
          edit.existing && isElapsedExisting(edit.existing)
            ? edit.existing.id
            : null,
      };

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

/**
 * Whether the stored observation is itself elapsed-only, and so can be
 * corrected in its own terms rather than replaced.
 *
 * A legacy offset is NOT one of these: correcting it would carry its unverified
 * classification onto a value somebody just stated, so it is superseded by a
 * new observation instead.
 */
const isElapsedExisting = (existing: TimingExistingEvent): boolean =>
  existing.captureSource === "ENTERED_AFTERWARD" && existing.occurredAt === null;
