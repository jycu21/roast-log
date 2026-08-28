import type {
  EventCaptureSource,
  RoastEvent,
  RoastMilestone,
} from "../../../shared/api/contracts";
import { canonicalEventFor } from "../../../entities/roast/roast-event";

/**
 * The roast as a list of things somebody observed.
 *
 * NOT A CURVE, and it cannot become one. There are at most six points here, all
 * of them written down by hand, and nothing joins them up: no interpolation
 * between milestones, no rate of rise, no reconstructed series. The application
 * has no continuous telemetry, and a timeline is the honest shape for what it
 * does have.
 *
 * Order is the order a roast happens in, and every entry is present only
 * because an event exists for it. A missing dry end leaves a gap rather than a
 * placeholder row implying somebody should feel bad about it.
 */

export const TIMELINE_ORDER: readonly RoastMilestone[] = [
  "CHARGE",
  "DRY_END",
  "FIRST_ISOLATED_CRACK",
  "FIRST_CRACK_START",
  "DROP",
  "ABORT",
];

export const MILESTONE_LABEL: Record<RoastMilestone, string> = {
  CHARGE: "Charge",
  DRY_END: "Dry end",
  FIRST_ISOLATED_CRACK: "First isolated crack",
  FIRST_CRACK_START: "Sustained first crack",
  DROP: "Drop",
  ABORT: "Aborted",
};

/**
 * How the observation reached the record, in words.
 *
 * A corrected event reads as ENTERED AFTERWARD even though it began as a live
 * mark, because by the time its time has been edited the live capture is no
 * longer what the number rests on. Nothing here may make a retrospective entry
 * look like something watched in real time.
 */
export const CAPTURE_LABEL: Record<EventCaptureSource, string> = {
  CAPTURED_LIVE: "Captured live",
  ENTERED_AFTERWARD: "Entered afterward",
  IMPORTED_ARTIFACT: "Imported artifact",
  LEGACY_UNVERIFIED: "Legacy · unverified",
};

export interface TimelineEntry {
  eventId: string;
  milestone: RoastMilestone;
  label: string;
  /** Null when there is no charge to measure from — only ABORT can be. */
  atSeconds: number | null;
  captureSource: EventCaptureSource;
  captureLabel: string;
  /** True once the time has been edited. */
  corrected: boolean;
  observations: RoastEvent["observations"];
  abortReason: string | null;
  note: string | null;
}

/**
 * One entry per milestone actually observed, in roast order.
 *
 * Where a milestone carries several observations — a live mark plus a later
 * correction, say — the canonical one is chosen by the same rule the rest of
 * the system uses, so the timeline and the plan comparison can never disagree
 * about which reading counts.
 */
export const eventTimeline = (
  events: readonly RoastEvent[],
): readonly TimelineEntry[] =>
  TIMELINE_ORDER.flatMap((milestone) => {
    const found = events.filter((event) => event.milestone === milestone);
    if (found.length === 0) return [];
    const chosen = canonicalEventFor(found, milestone)!;
    return [
      {
        eventId: chosen.id,
        milestone,
        label: MILESTONE_LABEL[milestone],
        atSeconds: chosen.atSeconds,
        captureSource: chosen.captureSource,
        captureLabel: CAPTURE_LABEL[chosen.captureSource],
        corrected: chosen.correctedAt !== null,
        observations: chosen.observations,
        abortReason: chosen.abortReason,
        note: chosen.note,
      },
    ];
  });

/** Which milestones have no observation at all and could still be added. */
export const recoverableMilestones = (
  events: readonly RoastEvent[],
): readonly RoastMilestone[] => {
  const present = new Set(events.map((event) => event.milestone));
  const aborted = present.has("ABORT");
  return (["DRY_END", "FIRST_ISOLATED_CRACK", "FIRST_CRACK_START", "DROP"] as const).filter(
    (milestone) =>
      !present.has(milestone) &&
      // An aborted roast never reached a drop, and offering to add one would
      // invite inventing the end of a roast that did not have one.
      !(aborted && milestone === "DROP"),
  );
};

export const isAborted = (events: readonly RoastEvent[]): boolean =>
  events.some((event) => event.milestone === "ABORT");
