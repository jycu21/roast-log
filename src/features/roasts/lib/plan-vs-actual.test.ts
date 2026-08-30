import { describe, expect, it } from "vitest";
import { hasAnyActual, planVsActual } from "./plan-vs-actual";
import type {
  ObservedRoastEvent,
  RoastEvent,
  RoastMilestone,
} from "../../../shared/api/contracts";

const event = (
  milestone: RoastMilestone,
  atSeconds: number | null,
  observations: RoastEvent["observations"] = [],
): ObservedRoastEvent => ({
  id: `e-${milestone}`,
  roastId: "roast-1",
  milestone,
  atSeconds,
  occurredAt: "2026-08-28T09:00:00.000Z",
  recordedAt: "2026-08-28T09:00:00.000Z",
  captureSource: "CAPTURED_LIVE",
  initialCaptureSource: "CAPTURED_LIVE",
  correctedAt: null,
  observations,
  abortReason: null,
  note: null,
});

const range = (low: string, high: string) => ({ low, high });

const PLAN = {
  drying: range("5:15", "5:35"),
  maillard: range("3:05", "3:25"),
  firstCrackProjected: range("8:20", "9:00"),
  development: range("1:15", "1:30"),
  deltaBtC: range("6", "7"),
};

const bead = (value: number) => [
  { sensorId: "beadProbe", value, unit: "CELSIUS" as const },
];

const rowFor = (
  rows: readonly { label: string; actual: string | null; missingBecause: string | null; plan: string }[],
  label: string,
) => rows.find((row) => row.label === label)!;

describe("a complete roast", () => {
  const events = [
    event("CHARGE", 0),
    event("DRY_END", 324),
    event("FIRST_CRACK_START", 516, bead(196)),
    event("DROP", 598, bead(202.4)),
  ];
  const rows = planVsActual(PLAN, events);

  it("shows each phase beside what it was aiming at", () => {
    expect(rowFor(rows, "Drying")).toMatchObject({
      plan: "5:15–5:35",
      actual: "5:24",
    });
    expect(rowFor(rows, "Maillard")).toMatchObject({
      plan: "3:05–3:25",
      actual: "3:12",
    });
    expect(rowFor(rows, "First crack")).toMatchObject({
      plan: "8:20–9:00",
      actual: "8:36",
    });
    expect(rowFor(rows, "Development")).toMatchObject({
      plan: "1:15–1:30",
      actual: "1:22",
    });
  });

  it("takes ΔBT from two readings someone actually wrote down", () => {
    expect(rowFor(rows, "ΔBT")).toMatchObject({
      plan: "6–7",
      actual: "6.4°C",
    });
  });

  /**
   * DIFFERENT FROM PLAN IS NOT BAD. There is no verdict, no pass/fail and no
   * colour anywhere in this shape — a red cell would call a deliberate choice
   * a defect on the roaster's behalf.
   */
  it("passes no judgement on a value outside its window", () => {
    const missed = planVsActual(PLAN, [
      event("CHARGE", 0),
      event("DRY_END", 500),
      event("FIRST_CRACK_START", 516),
    ]);
    const drying = rowFor(missed, "Drying");
    expect(drying.actual).toBe("8:20");
    for (const forbidden of ["ok", "status", "verdict", "tone", "colour", "color", "failed", "pass"])
      expect(Object.keys(drying)).not.toContain(forbidden);
  });
});

describe("missing stays missing", () => {
  it("derives nothing at all from an empty roast", () => {
    const rows = planVsActual(PLAN, []);
    expect(rows.every((row) => row.actual === null)).toBe(true);
    expect(hasAnyActual(rows)).toBe(false);
  });

  it("never interpolates a phase from the one beside it", () => {
    // Dry end was missed. Drying and Maillard are both unknowable; first crack
    // is not, and each answer stands on its own evidence.
    const rows = planVsActual(PLAN, [
      event("CHARGE", 0),
      event("FIRST_CRACK_START", 516),
      event("DROP", 598),
    ]);
    expect(rowFor(rows, "Drying").actual).toBeNull();
    expect(rowFor(rows, "Maillard").actual).toBeNull();
    expect(rowFor(rows, "First crack").actual).toBe("8:36");
    expect(rowFor(rows, "Development").actual).toBe("1:22");
  });

  it("says which observation is missing rather than going blank", () => {
    const rows = planVsActual(PLAN, [event("CHARGE", 0), event("DRY_END", 324)]);
    expect(rowFor(rows, "Maillard").missingBecause).toBe(
      "no sustained first crack recorded",
    );
    expect(rowFor(rows, "Development").missingBecause).toBe(
      "no sustained first crack recorded",
    );
  });

  it("needs a reading at BOTH ends for ΔBT", () => {
    const rows = planVsActual(PLAN, [
      event("CHARGE", 0),
      event("FIRST_CRACK_START", 516, bead(196)),
      event("DROP", 598),
    ]);
    expect(rowFor(rows, "ΔBT").actual).toBeNull();
    expect(rowFor(rows, "ΔBT").missingBecause).toBe(
      "no bead temperature recorded at both ends",
    );
  });

  it("does not turn a missing phase into zero", () => {
    const rows = planVsActual(PLAN, [event("CHARGE", 0), event("DROP", 598)]);
    for (const label of ["Drying", "Maillard", "Development"])
      expect(rowFor(rows, label).actual).not.toBe("0:00");
  });
});

/**
 * A dry end typed into Roast details is a real thing the operator recorded. It
 * lives as a number on the roast rather than as an observation, because dry end
 * has never been an event — and reading events alone made this table announce
 * "no dry end recorded" about a value sitting in the database.
 */
describe("a dry end the roast holds as a plain field", () => {
  it("is shown rather than reported as absent", () => {
    const rows = planVsActual(PLAN, [], { dryEndSeconds: 315 });
    expect(rowFor(rows, "Drying")).toMatchObject({
      actual: "5:15",
      missingBecause: null,
    });
  });

  it("never reads as no dry end recorded", () => {
    const rows = planVsActual(PLAN, [], { dryEndSeconds: 315 });
    expect(
      rows.map((row) => row.missingBecause).join(" "),
    ).not.toContain("no dry end recorded");
  });

  it("carries Maillard once a first crack observation exists beside it", () => {
    const rows = planVsActual(
      PLAN,
      [event("FIRST_CRACK_START", 545)],
      { dryEndSeconds: 315 },
    );
    expect(rowFor(rows, "Maillard")).toMatchObject({
      actual: "3:50",
      missingBecause: null,
    });
  });

  it("yields to a real observation, which carries a source and a history", () => {
    const rows = planVsActual(PLAN, [event("DRY_END", 324)], { dryEndSeconds: 315 });
    expect(rowFor(rows, "Drying").actual).toBe("5:24");
  });

  it("still says absent when the roast holds nothing either way", () => {
    const rows = planVsActual(PLAN, [], { dryEndSeconds: null });
    expect(rowFor(rows, "Drying")).toMatchObject({
      actual: null,
      missingBecause: "no dry end recorded",
    });
    expect(planVsActual(PLAN, [])).toEqual(rows);
  });
});

describe("the plan side", () => {
  it("still lists every phase when the roast has no plan at all", () => {
    const rows = planVsActual(null, [event("CHARGE", 0), event("DRY_END", 324)]);
    expect(rows.map((row) => row.label)).toEqual([
      "Drying",
      "Maillard",
      "First crack",
      "Development",
      "ΔBT",
    ]);
    // No plan means no target — not a borrowed one.
    expect(rows.every((row) => row.plan === "")).toBe(true);
    expect(rowFor(rows, "Drying").actual).toBe("5:24");
  });

  it("reads the targets it was given rather than recomputing them", () => {
    const rows = planVsActual({ drying: range("4:00", "4:20") }, []);
    expect(rowFor(rows, "Drying").plan).toBe("4:00–4:20");
  });
});

describe("corrected events", () => {
  it("uses the corrected time, because that is what happened", () => {
    const corrected: ObservedRoastEvent = {
      ...event("DRY_END", 306),
      captureSource: "ENTERED_AFTERWARD",
      correctedAt: "2026-08-28T10:00:00.000Z",
    };
    const rows = planVsActual(PLAN, [event("CHARGE", 0), corrected]);
    expect(rowFor(rows, "Drying").actual).toBe("5:06");
  });
});
