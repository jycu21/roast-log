import { describe, expect, it } from "vitest";

import { authoredStartingProfiles, type MachineBatchProfile } from "./batch-profile";
import { deserializeProfile, serializeProfile } from "./batch-profile-store";
import { M10_CONFIG } from "./machine";
import {
  adoptBatchPrior,
  materializeM10BatchPrior,
  reviewBatchPriorAdoption,
  type MachineBatchPriorState,
  type M10BatchPriorInput,
} from "./batch-prior";

const profile = (): MachineBatchProfile => authoredStartingProfiles(M10_CONFIG)[3]!;

const priorState = (p: MachineBatchProfile): MachineBatchPriorState => ({
  charge: p.charge,
  baseSequence: p.baseSequence,
  earlyEnergy: p.earlyEnergy,
  dryingSeconds: p.dryingSeconds,
  maillardSeconds: p.maillardSeconds,
  turningPointSeconds: p.turningPointSeconds,
  turningPointTempC: p.turningPointTempC,
  dryEndTempC: p.dryEndTempC,
  firstCrackTempC: p.firstCrackTempC,
});

const input = (p = profile()): M10BatchPriorInput => ({
  machine: M10_CONFIG,
  profile: {
    machineBatchProfileId: p.id,
    profileRevision: p.revision,
    nominalBatchSizeG: p.nominalBatchSizeG,
  },
});

const proposal = (version = "test-version") => {
  const p = profile();
  return materializeM10BatchPrior(input(p), () => ({
    state: priorState(p),
    modelVersion: version,
    reasons: [{
      reasonId: "M10_V1_RETAIN_AUTHORED_TRIGGERS",
      reason: "Test fixture only; no numeric template is approved here.",
      source: "STARTING_GUESS",
      targets: [{ kind: "BASE_TRIGGER", stepId: "s4", value: p.baseSequence[3]!.trigger }],
      inputFields: ["machine", "nominalBatchSizeG"],
    }],
    materializedAt: "2026-08-27T00:00:00.000Z",
  }));
};

describe("m10 batch-prior architecture", () => {
  it.each(["densityGramsPerLitre", "cupGoal", "lotId", "roastHistory"])(
    "rejects coffee/planning input %s at the closed runtime boundary",
    (key) => {
      const forbidden = { ...input(), [key]: "forbidden" } as M10BatchPriorInput;
      expect(() => materializeM10BatchPrior(forbidden, () => ({
        state: priorState(profile()),
        modelVersion: "test-version",
        reasons: [],
        materializedAt: "2026-08-27T00:00:00.000Z",
      }))).toThrow(/does not accept coffee or planning input/i);
    },
  );

  it("has no second planned-size authority and snapshots the selected profile size", () => {
    const made = proposal();
    expect(made.materialization.nominalBatchSizeG).toBe(800);
    expect(made.materialization).not.toHaveProperty("plannedBatchSizeG");
  });

  it("rejects any generated numeric leaf labelled stronger than STARTING_GUESS", () => {
    const p = profile();
    const bad = priorState(p);
    bad.charge = {
      ...bad.charge,
      STANDARD: { ...bad.charge.STANDARD, source: "MACHINE_DEFAULT" },
    };
    expect(() => materializeM10BatchPrior(input(p), () => ({
      state: bad,
      modelVersion: "test-version",
      reasons: [],
      materializedAt: "2026-08-27T00:00:00.000Z",
    }))).toThrow(/every numeric leaf.*STARTING_GUESS/i);
  });

  it("cannot turn the diagnostic turning-point expectation into a clock command", () => {
    const p = profile();
    const bad = priorState(p);
    bad.baseSequence = bad.baseSequence.map((step) => step.stepId === "s4"
      ? { ...step, trigger: { kind: "TIME", atSeconds: p.turningPointSeconds } }
      : step);
    expect(() => materializeM10BatchPrior(input(p), () => ({
      state: bad,
      modelVersion: "test-version",
      reasons: [],
      materializedAt: "2026-08-27T00:00:00.000Z",
    }))).toThrow(/turning-point.*observed roast event.*not a command/i);
  });

  it("does not make development or delta BT batch-prior output", () => {
    expect(proposal().state).not.toHaveProperty("developmentSeconds");
    expect(proposal().state).not.toHaveProperty("deltaBtC");
  });

  it("roundtrips materialization metadata without regenerating it", () => {
    const p = adoptBatchPrior(profile(), proposal(), { roastCount: 0, calibratedLeafCount: 0 }, "2026-08-27T01:00:00.000Z");
    const restored = deserializeProfile(serializeProfile(p));
    expect(restored.batchPrior).toEqual(p.batchPrior);
    expect(restored.batchPrior?.materialization.materializedAt)
      .toBe("2026-08-27T00:00:00.000Z");
  });
});

describe("batch-prior version adoption", () => {
  it("offers explicit whole replacement only for a pristine prior", () => {
    expect(reviewBatchPriorAdoption(profile(), proposal("v2"), {
      roastCount: 0,
      calibratedLeafCount: 0,
    }).status).toBe("AVAILABLE_FULL_REPLACEMENT");
  });

  it("never silently rebases a used profile", () => {
    expect(reviewBatchPriorAdoption(profile(), proposal("v2"), {
      roastCount: 1,
      calibratedLeafCount: 0,
    }).status).toBe("MANUAL_MIGRATION_REQUIRED");
    expect(() => adoptBatchPrior(
      profile(), proposal("v2"), { roastCount: 1, calibratedLeafCount: 0 }, "now",
    )).toThrow(/cannot be rebased automatically/i);
  });

  it("never silently rebases a calibrated profile", () => {
    expect(reviewBatchPriorAdoption(profile(), proposal("v2"), {
      roastCount: 0,
      calibratedLeafCount: 1,
    }).status).toBe("MANUAL_MIGRATION_REQUIRED");
  });

  it("replaces the prior whole and preserves roast-target leaves", () => {
    const before = profile();
    const next = adoptBatchPrior(
      before, proposal("v2"), { roastCount: 0, calibratedLeafCount: 0 }, "2026-08-27T01:00:00.000Z",
    );
    expect(next.developmentSeconds).toEqual(before.developmentSeconds);
    expect(next.deltaBtC).toEqual(before.deltaBtC);
    expect(next.batchPrior?.adoptionHistory).toHaveLength(1);
    expect(next.batchPrior?.adoptionHistory[0]?.kind).toBe("FULL_REPLACEMENT");
  });

  it("rejects a proposal for another profile instead of borrowing it", () => {
    const other = authoredStartingProfiles(M10_CONFIG)[2]!;
    expect(reviewBatchPriorAdoption(other, proposal("v2"), {
      roastCount: 0,
      calibratedLeafCount: 0,
    }).status).toBe("KEEP_CURRENT");
  });
});
