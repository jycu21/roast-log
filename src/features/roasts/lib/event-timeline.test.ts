import { describe, expect, it } from "vitest";
import {
  CAPTURE_LABEL,
  eventTimeline,
  isAborted,
  recoverableMilestones,
} from "./event-timeline";
import type {
  ObservedRoastEvent,
  RoastEvent,
  RoastMilestone,
} from "../../../shared/api/contracts";

const event = (
  milestone: RoastMilestone,
  atSeconds: number | null,
  extra: Partial<ObservedRoastEvent> = {},
): RoastEvent => ({
  id: `e-${milestone}`,
  roastId: "roast-1",
  milestone,
  atSeconds,
  occurredAt: "2026-08-28T09:00:00.000Z",
  recordedAt: "2026-08-28T09:00:00.000Z",
  captureSource: "CAPTURED_LIVE",
  initialCaptureSource: "CAPTURED_LIVE",
  correctedAt: null,
  observations: [],
  abortReason: null,
  note: null,
  ...extra,
});

describe("the timeline is a list, not a curve", () => {
  it("has one entry per observed milestone and nothing between them", () => {
    const entries = eventTimeline([
      event("CHARGE", 0),
      event("DRY_END", 324),
      event("DROP", 598),
    ]);
    // Three observations in, three entries out. Nothing was invented to join
    // them up, and there is no fourth point anywhere.
    expect(entries).toHaveLength(3);
    expect(entries.map((entry) => entry.milestone)).toEqual([
      "CHARGE",
      "DRY_END",
      "DROP",
    ]);
  });

  it("carries no series, samples or rate of rise", () => {
    const [entry] = eventTimeline([event("CHARGE", 0)]);
    for (const forbidden of [
      "samples",
      "series",
      "points",
      "rateOfRise",
      "ror",
      "curve",
      "temperatures",
    ])
      expect(Object.keys(entry!)).not.toContain(forbidden);
  });

  it("leaves a gap rather than a placeholder for what was never marked", () => {
    const entries = eventTimeline([event("CHARGE", 0), event("DROP", 598)]);
    expect(entries.map((entry) => entry.milestone)).not.toContain("DRY_END");
    expect(entries.map((entry) => entry.milestone)).not.toContain(
      "FIRST_CRACK_START",
    );
  });

  it("reads in the order a roast happens", () => {
    const entries = eventTimeline([
      event("DROP", 598),
      event("CHARGE", 0),
      event("FIRST_CRACK_START", 516),
      event("FIRST_ISOLATED_CRACK", 480),
    ]);
    expect(entries.map((entry) => entry.milestone)).toEqual([
      "CHARGE",
      "FIRST_ISOLATED_CRACK",
      "FIRST_CRACK_START",
      "DROP",
    ]);
  });

  it("shows only readings somebody wrote down", () => {
    const [entry] = eventTimeline([
      event("CHARGE", 0, {
        observations: [{ sensorId: "beadProbe", value: 211, unit: "CELSIUS" }],
      }),
    ]);
    expect(entry!.observations).toHaveLength(1);
    expect(eventTimeline([event("DRY_END", 300)])[0]!.observations).toEqual([]);
  });
});

/**
 * A retrospective entry must never look like something watched in real time.
 * This is the assertion that keeps recovery honest.
 */
describe("capture source", () => {
  it("distinguishes all four ways an observation arrives", () => {
    expect(CAPTURE_LABEL.CAPTURED_LIVE).toBe("Captured live");
    expect(CAPTURE_LABEL.ENTERED_AFTERWARD).toBe("Entered afterward");
    expect(CAPTURE_LABEL.IMPORTED_ARTIFACT).toBe("Imported artifact");
    expect(CAPTURE_LABEL.LEGACY_UNVERIFIED).toBe("Legacy · unverified");
  });

  it("shows a retrospective event as retrospective", () => {
    const [entry] = eventTimeline([
      event("DRY_END", 324, {
        captureSource: "ENTERED_AFTERWARD",
        initialCaptureSource: "ENTERED_AFTERWARD",
      }),
    ]);
    expect(entry!.captureLabel).toBe("Entered afterward");
    expect(entry!.captureLabel).not.toMatch(/live/i);
  });

  it("marks a corrected event as corrected", () => {
    const [entry] = eventTimeline([
      event("DRY_END", 306, {
        captureSource: "ENTERED_AFTERWARD",
        correctedAt: "2026-08-28T10:00:00.000Z",
      }),
    ]);
    expect(entry!.corrected).toBe(true);
    // It began life as a live mark, but the number no longer rests on that.
    expect(entry!.captureLabel).toBe("Entered afterward");
  });

  it("prefers the most recently written observation of one milestone", () => {
    const entries = eventTimeline([
      event("DRY_END", 324, { id: "old" }),
      event("DRY_END", 306, {
        id: "new",
        captureSource: "ENTERED_AFTERWARD",
        correctedAt: "2026-08-28T11:00:00.000Z",
      }),
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.atSeconds).toBe(306);
  });
});

describe("what can still be recovered", () => {
  it("offers only what has no observation yet", () => {
    const missing = recoverableMilestones([
      event("CHARGE", 0),
      event("DRY_END", 324),
    ]);
    expect(missing).toContain("FIRST_CRACK_START");
    expect(missing).toContain("FIRST_ISOLATED_CRACK");
    expect(missing).toContain("DROP");
    expect(missing).not.toContain("DRY_END");
  });

  it("never offers to add a drop to an aborted roast", () => {
    // An aborted roast did not reach a drop. Offering one would invite
    // inventing the end of a roast that did not have one.
    const missing = recoverableMilestones([
      event("CHARGE", 0),
      event("ABORT", 120, { abortReason: "MACHINE_PROBLEM" }),
    ]);
    expect(missing).not.toContain("DROP");
    expect(missing).toContain("DRY_END");
  });
});

describe("an aborted roast", () => {
  const events = [
    event("CHARGE", 0),
    event("DRY_END", 300),
    event("ABORT", 420, { abortReason: "MACHINE_PROBLEM" }),
  ];

  it("is recognised without needing a drop", () => {
    expect(isAborted(events)).toBe(true);
    expect(events.some((candidate) => candidate.milestone === "DROP")).toBe(false);
  });

  it("keeps every observation made before it", () => {
    const entries = eventTimeline(events);
    expect(entries.map((entry) => entry.milestone)).toEqual([
      "CHARGE",
      "DRY_END",
      "ABORT",
    ]);
  });

  it("carries its reason", () => {
    const entries = eventTimeline(events);
    expect(entries.at(-1)?.abortReason).toBe("MACHINE_PROBLEM");
  });
});
