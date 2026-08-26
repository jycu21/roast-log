import { describe, expect, it } from "vitest";

import {
  MEASUREMENTS,
  MEASUREMENT_POLICY,
  extractorFor,
  selectComparable,
  type MeasurementValue,
} from "./measurements";

const roast = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  greenLotId: "kenya",
  machineBatchProfileId: "Kaleido M10:600",
  cupGoal: "OMNI" as const,
  turningPointSeconds: 55,
  turningPointTempC: 95,
  dryEndSeconds: 310,
  dryEndTempC: 166,
  firstCrackSeconds: 486,
  firstCrackTempC: 196,
  dropSeconds: 570,
  dropTempC: 202,
  greenInGrams: 600,
  roastedOutGrams: 528,
  primaryOutcome: null,
  approved: true,
  ...over,
});

describe("all eight measurements exist", () => {
  it("promises exactly the eight the architecture names", () => {
    expect([...MEASUREMENTS]).toEqual([
      "TURNING_POINT_SECONDS",
      "TURNING_POINT_TEMP_C",
      "DRY_END_SECONDS",
      "DRY_END_TEMP_C",
      "FIRST_CRACK_TEMP_C",
      "DEVELOPMENT_SECONDS",
      "DELTA_BT",
      "WEIGHT_LOSS_PCT",
    ]);
  });

  it("gives every one an extractor and a policy — none is deferred", () => {
    // An earlier revision listed eight here and implemented five. The
    // architecture must not promise a metric the API cannot request.
    for (const m of MEASUREMENTS) {
      expect(extractorFor(m)).toBeTypeOf("function");
      expect(MEASUREMENT_POLICY[m]).toBeDefined();
    }
  });

  it("reads each raw measurement off a roast", () => {
    const r = roast();
    const value = (m: MeasurementValue) => extractorFor(m)(r);
    expect(value("TURNING_POINT_SECONDS")).toBe(55);
    expect(value("TURNING_POINT_TEMP_C")).toBe(95);
    expect(value("DRY_END_SECONDS")).toBe(310);
    expect(value("DRY_END_TEMP_C")).toBe(166);
    expect(value("FIRST_CRACK_TEMP_C")).toBe(196);
  });

  it("derives development and delta BT rather than storing them", () => {
    const r = roast();
    expect(extractorFor("DEVELOPMENT_SECONDS")(r)).toBe(570 - 486);
    expect(extractorFor("DELTA_BT")(r)).toBe(202 - 196);
  });

  it("derives weight loss as a percentage", () => {
    expect(extractorFor("WEIGHT_LOSS_PCT")(roast())).toBeCloseTo(12, 5);
  });

  it("returns null rather than a number when an input is missing", () => {
    expect(extractorFor("DELTA_BT")(roast({ dropTempC: null }))).toBeNull();
    expect(extractorFor("DEVELOPMENT_SECONDS")(roast({ firstCrackSeconds: null }))).toBeNull();
    expect(extractorFor("WEIGHT_LOSS_PCT")(roast({ roastedOutGrams: null }))).toBeNull();
  });

  it("refuses a weight loss that cannot be true", () => {
    // Roasting removes mass. Out heavier than in is a typo, not a measurement.
    expect(extractorFor("WEIGHT_LOSS_PCT")(roast({ roastedOutGrams: 700 }))).toBeNull();
  });
});

describe("cup goal is a dimension only where the goal actually bears on it", () => {
  it("requires a matching goal for the goal-sensitive measurements", () => {
    for (const m of ["DEVELOPMENT_SECONDS", "DELTA_BT", "WEIGHT_LOSS_PCT"] as const)
      expect(MEASUREMENT_POLICY[m].cupGoalIsADimension).toBe(true);
  });

  it("ignores the goal for turning point, which the goal does not reach", () => {
    // Turning point is largely the probe and the mass in the drum. Splitting
    // that evidence by goal throws most of it away for nothing.
    for (const m of ["TURNING_POINT_SECONDS", "TURNING_POINT_TEMP_C", "DRY_END_SECONDS", "DRY_END_TEMP_C", "FIRST_CRACK_TEMP_C"] as const)
      expect(MEASUREMENT_POLICY[m].cupGoalIsADimension).toBe(false);
  });
});

describe("selection respects the profile boundary for every measurement", () => {
  const target = { id: "t", greenLotId: "kenya", machineBatchProfileId: "Kaleido M10:600", cupGoal: "OMNI" as const };

  it.each([...MEASUREMENTS])("never crosses a batch profile for %s", (m) => {
    const chosen = selectComparable(m, target, [
      roast({ id: "same", machineBatchProfileId: "Kaleido M10:600" }),
      roast({ id: "other-size", machineBatchProfileId: "Kaleido M10:1000" }),
      roast({ id: "other-machine", machineBatchProfileId: "Probat P12:600" }),
      roast({ id: "unrecorded", machineBatchProfileId: null }),
    ]);
    expect(chosen.map((r) => r.id)).toEqual(["same"]);
  });

  it("splits a goal-sensitive measurement by goal, and does not split the rest", () => {
    const candidates = [
      roast({ id: "omni", cupGoal: "OMNI" }),
      roast({ id: "milk", cupGoal: "MILK" }),
    ];
    expect(selectComparable("DELTA_BT", target, candidates).map((r) => r.id)).toEqual(["omni"]);
    expect(selectComparable("TURNING_POINT_SECONDS", target, candidates).map((r) => r.id))
      .toEqual(["omni", "milk"]);
  });

  it("drops a candidate that has no value for the measurement asked about", () => {
    const chosen = selectComparable("DRY_END_TEMP_C", target, [
      roast({ id: "has", dryEndTempC: 166 }),
      roast({ id: "hasnt", dryEndTempC: null }),
    ]);
    expect(chosen.map((r) => r.id)).toEqual(["has"]);
  });

  it("selects nothing when the TARGET has no recorded profile", () => {
    // Every other test here uses a real target profile, where an inline
    // `candidate === target` behaves identically to the shared primitive. This
    // is the case that separates them: two unrecorded profiles must not match.
    const unrecorded = { id: "t", greenLotId: "kenya", machineBatchProfileId: null, cupGoal: "OMNI" as const };
    expect(
      selectComparable("DELTA_BT", unrecorded, [roast({ id: "a", machineBatchProfileId: null })]),
    ).toEqual([]);
  });

  it("never compares a roast with itself", () => {
    expect(selectComparable("DELTA_BT", target, [roast({ id: "t" })])).toEqual([]);
  });
});
