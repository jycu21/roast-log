import { describe, expect, it } from "vitest";

import { M10_CONFIG } from "./machine";
import { authoredStartingProfiles, stepOf, valueAt, type CalibrationTarget } from "./batch-profile";
import {
  approveCalibration,
  deserializeProfile,
  serializeProfile,
  updateProfileValue,
} from "./batch-profile-store";

const profileAt = (g: number) => {
  const p = authoredStartingProfiles(M10_CONFIG).find((x) => x.nominalBatchSizeG === g);
  if (!p) throw new Error(`no profile at ${g} g`);
  return p;
};

const roundTrip = (g = 800) => deserializeProfile(serializeProfile(profileAt(g)));

const evidence = {
  measurement: "DRY_END_TEMP_C",
  n: 8,
  distinctLots: 3,
  values: [166, 167, 168, 168, 169],
};

describe("persistence round-trips the RELATIONSHIP, not its rendered result", () => {
  it("returns a structurally identical profile", () => {
    expect(roundTrip()).toEqual(profileAt(800));
  });

  it("loads pre-versioning profiles as legacy metadata without regenerating a prior", () => {
    const legacy = { ...profileAt(800) } as Partial<ReturnType<typeof profileAt>>;
    delete legacy.batchPrior;
    expect(deserializeProfile(JSON.stringify(legacy)).batchPrior).toBeNull();
  });

  it("keeps a phase fraction a fraction, never a resolved temperature", () => {
    // 0.45 must survive as 0.45. Storing 177.6 would detach the row from the
    // baselines it was interpolated from, and calibrating dry end would then
    // change nothing.
    expect(stepOf(roundTrip(), "s11").trigger).toMatchObject({
      kind: "PHASE_FRACTION",
      phase: "MAILLARD",
      fraction: { value: 0.45, source: "STARTING_GUESS" },
    });
  });

  it("keeps a sensor window a window, never its average", () => {
    expect(stepOf(roundTrip(), "s6").trigger).toMatchObject({
      kind: "SENSOR_WINDOW",
      sensorId: "beadProbe",
      range: { value: { min: 135, max: 140 } },
    });
  });

  it("keeps a time window a window", () => {
    expect(stepOf(roundTrip(), "s3").trigger).toMatchObject({
      kind: "TIME_WINDOW",
      seconds: { value: { min: 15, max: 20 } },
    });
  });

  it("keeps an event offset relative, never an absolute timestamp", () => {
    expect(stepOf(roundTrip(), "s15").trigger).toMatchObject({
      kind: "ROAST_EVENT",
      event: "FIRST_CRACK_START",
      afterSeconds: { value: 20 },
    });
    expect(stepOf(roundTrip(), "s15").trigger).not.toHaveProperty("atSeconds");
  });

  it("carries a source on every numeric leaf through the round trip", () => {
    for (const step of roundTrip().baseSequence)
      for (const sp of step.setpoints) expect(sp.value.source).toBe("STARTING_GUESS");
  });

  it("does not normalize an empty patch into 'not configured'", () => {
    // STANDARD = no difference from base is a DEFINITION. null would read as
    // "nobody set this up". Same distinction as corrections null vs [].
    const back = roundTrip();
    expect(back.earlyEnergy.STANDARD).toEqual({ setpointOverrides: [], triggerOverrides: [] });
    expect(back.earlyEnergy.STANDARD).not.toBeNull();
    expect(back.earlyEnergy.GENTLER.triggerOverrides).toEqual([]);
  });
});

describe("a calibration mutates exactly one numeric leaf", () => {
  const strongerS6: CalibrationTarget = {
    kind: "EARLY_ENERGY_SETPOINT", bias: "STRONGER", stepId: "s6", channelId: "heater",
  };

  it("leaves every neighbouring container byte-for-byte unchanged", () => {
    const before = profileAt(800);
    const after = approveCalibration(before, {
      revision: before.revision, target: strongerS6, proposedValue: 100,
      evidenceReviewed: evidence, approvedByUserAt: "2026-08-26T00:00:00Z",
    }).profile;

    expect(after.baseSequence).toEqual(before.baseSequence);
    expect(after.earlyEnergy.GENTLER).toEqual(before.earlyEnergy.GENTLER);
    expect(after.earlyEnergy.STANDARD).toEqual(before.earlyEnergy.STANDARD);
    expect(after.charge).toEqual(before.charge);
    expect(valueAt(after, strongerS6).source).toBe("MACHINE_DEFAULT");
  });

  it("does not cache a derived cue back into machine memory", () => {
    // Calibrating dry end must not rewrite the stored Maillard fractions. They
    // change only when a NEW plan resolves them.
    const before = profileAt(800);
    const after = approveCalibration(before, {
      revision: before.revision,
      target: { kind: "PROFILE_FIELD", field: "dryEndTempC" },
      proposedValue: 168, evidenceReviewed: evidence, approvedByUserAt: "2026-08-26T00:00:00Z",
    }).profile;

    expect(after.dryEndTempC).toEqual({ value: 168, source: "MACHINE_DEFAULT" });
    expect(after.baseSequence).toEqual(before.baseSequence);
    expect(stepOf(after, "s11").trigger).toEqual(stepOf(before, "s11").trigger);
  });
});

describe("every planning-relevant write bumps the revision", () => {
  const targets: CalibrationTarget[] = [
    { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
    // Nested. More likely to expose a missed revision path than a top-level field.
    { kind: "EARLY_ENERGY_SETPOINT", bias: "STRONGER", stepId: "s6", channelId: "heater" },
    { kind: "CHARGE", bias: "STANDARD" },
    { kind: "PROFILE_FIELD", field: "dryEndTempC" },
    { kind: "PROFILE_FIELD", field: "firstCrackTempC" },
    { kind: "PROFILE_FIELD", field: "turningPointTempC" },
    { kind: "PROFILE_FIELD", field: "turningPointSeconds" },
  ];

  it.each(targets)("bumps for %j", (target) => {
    const before = profileAt(800);
    const after = updateProfileValue(before, target, 77);
    expect(after.revision).toBe(before.revision + 1);
  });

  it("bumps for a phase window too", () => {
    const before = profileAt(800);
    const after = updateProfileValue(
      before, { kind: "PROFILE_FIELD", field: "developmentSeconds" }, { min: 80, max: 95 },
    );
    expect(after.revision).toBe(before.revision + 1);
  });

  it("bumps for the delta BT base a cup goal composes onto", () => {
    const before = profileAt(800);
    const after = updateProfileValue(
      before, { kind: "PROFILE_FIELD", field: "deltaBtC" }, { min: 5, max: 7 },
    );
    expect(after.revision).toBe(before.revision + 1);
  });

  it("bumps for a numeric trigger value", () => {
    const before = profileAt(800);
    const after = updateProfileValue(
      before, { kind: "BASE_TRIGGER_VALUE", stepId: "s15" }, 25,
    );
    expect(after.revision).toBe(before.revision + 1);
    expect(stepOf(after, "s15").trigger).toMatchObject({ afterSeconds: { value: 25, source: "ADJUSTED" } });
  });
});

describe("the protected calibration path", () => {
  it("refuses a client-supplied MACHINE_DEFAULT", () => {
    // "Machine default" is a claim about the machine. A generic profile update
    // must not be able to assert it.
    expect(() =>
      updateProfileValue(profileAt(800), { kind: "PROFILE_FIELD", field: "dryEndTempC" }, 168, "MACHINE_DEFAULT" as never),
    ).toThrow(/approveCalibration/i);
  });

  it("labels an ordinary hand edit as adjusted", () => {
    const p = updateProfileValue(profileAt(800), { kind: "PROFILE_FIELD", field: "dryEndTempC" }, 168);
    expect(p.dryEndTempC).toEqual({ value: 168, source: "ADJUSTED" });
  });

  it("rejects an approval against a stale revision", () => {
    const p = profileAt(800);
    expect(() =>
      approveCalibration(p, {
        revision: p.revision - 1,
        target: { kind: "PROFILE_FIELD", field: "dryEndTempC" },
        proposedValue: 168, evidenceReviewed: evidence, approvedByUserAt: "2026-08-26T00:00:00Z",
      }),
    ).toThrow(/revision/i);
  });

  it("stores the CLAIM that was approved, not only the resulting value", () => {
    const before = profileAt(800);
    const { record } = approveCalibration(before, {
      revision: before.revision,
      target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
      proposedValue: 95, evidenceReviewed: evidence, approvedByUserAt: "2026-08-26T00:00:00Z",
    });

    expect(record).toEqual({
      profileId: before.id,
      fromRevision: 0,
      toRevision: 1,
      target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
      targetPath: "base sequence · s5 · heater",
      previousValue: 100,
      previousSource: "STARTING_GUESS",
      approvedValue: 95,
      approvedSource: "MACHINE_DEFAULT",
      evidenceReviewed: evidence,
      approvedByUserAt: "2026-08-26T00:00:00Z",
    });
  });

  it("keeps the target path, so a deep claim is still answerable later", () => {
    const before = profileAt(800);
    const { record } = approveCalibration(before, {
      revision: before.revision,
      target: { kind: "EARLY_ENERGY_SETPOINT", bias: "STRONGER", stepId: "s6", channelId: "heater" },
      proposedValue: 100, evidenceReviewed: evidence, approvedByUserAt: "2026-08-26T00:00:00Z",
    });
    expect(record.targetPath).toBe("STRONGER early energy · s6 · heater");
    expect(record.previousValue).toBe(100);
  });

  it("never touches another profile", () => {
    const p700 = profileAt(700);
    const p800 = profileAt(800);
    approveCalibration(p800, {
      revision: p800.revision,
      target: { kind: "PROFILE_FIELD", field: "dryEndTempC" },
      proposedValue: 168, evidenceReviewed: evidence, approvedByUserAt: "2026-08-26T00:00:00Z",
    });
    expect(p700.dryEndTempC.source).toBe("STARTING_GUESS");
    expect(p800.dryEndTempC.source).toBe("STARTING_GUESS"); // input untouched
  });
});
