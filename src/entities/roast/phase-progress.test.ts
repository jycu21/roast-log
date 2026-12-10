import { describe, expect, it } from "vitest";

import { sourced } from "./number-source";
import { PHASE_PROGRESS_BASIS, resolvePhaseCue, type PhaseBaselines } from "./phase-progress";

const baselines: PhaseBaselines = {
  chargeTempC: sourced(211, "STARTING_GUESS"),
  dryEndTempC: sourced(165, "STARTING_GUESS"),
  firstCrackTempC: sourced(193, "STARTING_GUESS"),
  developmentSeconds: sourced({ min: 75, max: 90 }, "STARTING_GUESS"),
  sensorId: "beadProbe",
};

describe("a phase owns how its fraction resolves", () => {
  it("does not make PHASE_FRACTION one universal arithmetic operation", () => {
    // Maillard progress is measured between two sensor baselines. Development
    // progress is measured as a duration after an event. Same trigger shape,
    // genuinely different mechanics — so the PHASE decides, not the trigger.
    expect(PHASE_PROGRESS_BASIS.MAILLARD.kind).toBe("SENSOR_BASELINES");
    expect(PHASE_PROGRESS_BASIS.DEVELOPMENT.kind).toBe("TARGET_DURATION");
  });

  it("keeps the trigger free of resolution mechanics", () => {
    // Otherwise every Maillard row would repeat the same rule, and the day the
    // rule changed, four rows would have to agree to change with it.
    const trigger = { kind: "PHASE_FRACTION", phase: "MAILLARD", fraction: sourced(0.45, "STARTING_GUESS") } as const;
    expect(trigger).not.toHaveProperty("basis");
  });
});

/** Narrows a cue, failing the test rather than the type-checker. */
const tempCue = (phase: "DRYING" | "MAILLARD", fraction: number, a: PhaseBaselines) => {
  const cue = resolvePhaseCue(phase, fraction, a);
  expect(cue?.kind).toBe("TEMPERATURE");
  if (cue?.kind !== "TEMPERATURE") throw new Error("unreachable");
  return cue;
};

const afterCue = (fraction: number, a: PhaseBaselines) => {
  const cue = resolvePhaseCue("DEVELOPMENT", fraction, a);
  expect(cue?.kind).toBe("SECONDS_AFTER_EVENT");
  if (cue?.kind !== "SECONDS_AFTER_EVENT") throw new Error("unreachable");
  return cue;
};

describe("resolving a phase cue", () => {
  it("interpolates a Maillard cue between the dry-end and first-crack baselines", () => {
    const cue = tempCue("MAILLARD", 0.45, baselines);
    expect(cue.sensorId).toBe("beadProbe");
    // 165 + 0.45 * (193 - 165) = 177.6
    expect(cue.value).toBeCloseTo(177.6, 5);
  });

  it("names which probe the derived temperature belongs to", () => {
    expect(tempCue("MAILLARD", 0.2, baselines).sensorId).toBe("beadProbe");
  });

  it("resolves a development cue as a window after first crack, not a temperature", () => {
    const cue = afterCue(1, baselines);
    expect(cue.event).toBe("FIRST_CRACK_START");
    expect(cue.seconds).toEqual({ min: 75, max: 90 });
  });

  it("scales a partial development fraction across the window", () => {
    expect(afterCue(0.5, baselines).seconds).toEqual({ min: 37.5, max: 45 });
  });

  it("records the inputs it was worked out from", () => {
    const cue = tempCue("MAILLARD", 0.45, baselines);
    expect(cue.inputs).toEqual([
      { name: "dryEndTempC", value: 165, source: "STARTING_GUESS" },
      { name: "firstCrackTempC", value: 193, source: "STARTING_GUESS" },
    ]);
  });

  it("inherits the WEAKEST source of its inputs, never a stronger one", () => {
    // A value worked out from a guess is still a guess, however precise it looks.
    expect(tempCue("MAILLARD", 0.45, baselines).source).toBe("STARTING_GUESS");

    const halfCalibrated: PhaseBaselines = {
      ...baselines,
      dryEndTempC: sourced(168, "MACHINE_DEFAULT"),
    };
    // firstCrackTempC is still a guess, so the result still is.
    expect(tempCue("MAILLARD", 0.45, halfCalibrated).source).toBe("STARTING_GUESS");

    const bothCalibrated: PhaseBaselines = {
      ...baselines,
      dryEndTempC: sourced(168, "MACHINE_DEFAULT"),
      firstCrackTempC: sourced(195, "MEASURED"),
    };
    expect(tempCue("MAILLARD", 0.45, bothCalibrated).source).toBe("CALCULATED");
  });

  it("follows its baselines when one of them is calibrated", () => {
    const before = tempCue("MAILLARD", 0.45, baselines);
    const after = tempCue("MAILLARD", 0.45, {
      ...baselines,
      dryEndTempC: sourced(168, "MACHINE_DEFAULT"),
    });
    expect(after.value).not.toBe(before.value);
  });

  it("declines to resolve when an baseline it needs was never recorded", () => {
    const missing: PhaseBaselines = { ...baselines, firstCrackTempC: sourced<number>(null, "STARTING_GUESS") };
    expect(resolvePhaseCue("MAILLARD", 0.45, missing)).toBeNull();
  });
});

describe("relationship in the profile, result in the plan", () => {
  // The distinction this whole model turns on. The profile stores
  // PHASE_FRACTION(MAILLARD, 0.45); a resolved plan snapshots what that came to
  // at the moment it was made. Keeping only one of the two loses a behaviour.
  const planMade = (a: PhaseBaselines) => {
    const cue = tempCue("MAILLARD", 0.45, a);
    return { cueC: cue.value, source: cue.source, inputs: cue.inputs };
  };

  it("freezes the old plan and moves the new one when an baseline is calibrated", () => {
    const oldPlan = planMade(baselines);
    const oldPlanCopy = structuredClone(oldPlan);

    // Months later the dry-end baseline is calibrated from real roasts.
    const calibrated: PhaseBaselines = { ...baselines, dryEndTempC: sourced(168, "MACHINE_DEFAULT") };
    const newPlan = planMade(calibrated);

    expect(newPlan.cueC).not.toBe(oldPlan.cueC);   // the NEW plan follows the baseline
    expect(oldPlan).toEqual(oldPlanCopy);          // the OLD plan did not move
  });

  it("lets the old plan still say what it was planned against", () => {
    const oldPlan = planMade(baselines);
    expect(oldPlan.inputs).toEqual([
      { name: "dryEndTempC", value: 165, source: "STARTING_GUESS" },
      { name: "firstCrackTempC", value: 193, source: "STARTING_GUESS" },
    ]);
    expect(oldPlan.source).toBe("STARTING_GUESS");
  });

  it("does not let a snapshot inherit a strength its inputs never had", () => {
    // 177.6 looks far more exact than 165 and 193. It is not better evidence.
    expect(planMade(baselines).source).toBe("STARTING_GUESS");
  });
});
