import { describe, expect, it } from "vitest";

import { isReachable, channel, M10_CONFIG } from "./machine";
import { sourced } from "./number-source";
import {
  adjust,
  authoredStartingProfiles,
  BIASES,
  calibrate,
  setpointOf,
  stepOf,
  valueAt,
  type CalibrationTarget,
} from "./batch-profile";
import { assertValidTrigger, describeTrigger } from "./step-trigger";

const baseAt = (stepId: string, channelId: string): CalibrationTarget => ({
  kind: "BASE_SETPOINT", stepId, channelId,
});

const profiles = () => authoredStartingProfiles(M10_CONFIG);
const profileAt = (g: number) => {
  const p = profiles().find((x) => x.nominalBatchSizeG === g);
  if (!p) throw new Error(`no profile at ${g} g`);
  return p;
};

describe("machine batch profiles", () => {
  it("gives the M10 its six configured profiles", () => {
    expect(profiles().map((p) => p.nominalBatchSizeG)).toEqual([
      500, 600, 700, 800, 900, 1000,
    ]);
  });

  it("keys every profile to its machine, and to itself", () => {
    for (const p of profiles()) {
      expect(p.machineId).toBe(M10_CONFIG.name);
      expect(p.id).toBe(`${M10_CONFIG.name}:${p.nominalBatchSizeG}`);
    }
    expect(new Set(profiles().map((p) => p.id)).size).toBe(6);
  });

  it("seeds every profile identically — no invented batch-specific detail", () => {
    const seqs = profiles().map((p) => p.baseSequence);
    for (const seq of seqs) expect(seq).toEqual(seqs[0]);
  });

  it("gives each profile its OWN sequence objects, not a shared one", () => {
    // Identical values are expected on day one. Shared ownership is not:
    // calibrating the 500 g profile must not silently move 1000 g.
    const [a, b] = [profileAt(500), profileAt(1000)];
    expect(a.baseSequence).not.toBe(b.baseSequence);
    expect(a.baseSequence[0]).not.toBe(b.baseSequence[0]);
    expect(a.baseSequence[0]!.setpoints[0]).not.toBe(b.baseSequence[0]!.setpoints[0]);
  });

  it("marks every VALUE a starting guess, down to each setpoint", () => {
    const p = profileAt(800);
    expect(p.charge.STANDARD.source).toBe("STARTING_GUESS");
    expect(p.dryEndTempC.source).toBe("STARTING_GUESS");
    for (const step of p.baseSequence) {
      for (const sp of step.setpoints) expect(sp.value.source).toBe("STARTING_GUESS");
    }
  });

  it("lets one field be calibrated while its neighbours stay guesses", () => {
    const p = { ...profileAt(800), dryEndTempC: sourced(168, "MACHINE_DEFAULT" as const) };
    expect(p.dryEndTempC.source).toBe("MACHINE_DEFAULT");
    expect(p.charge.STANDARD.source).toBe("STARTING_GUESS");
  });

  it("lets ONE SETPOINT be calibrated without relabelling the sequence", () => {
    // Six roasts supporting "heat 95 at s5" say nothing about "air 35 at s2".
    const p = calibrate(profileAt(800), baseAt("s5", "heater"), 95, "MACHINE_DEFAULT");
    expect(setpointOf(p, "s5", "heater")).toEqual({ value: 95, source: "MACHINE_DEFAULT" });
    expect(setpointOf(p, "s2", "airflow").source).toBe("STARTING_GUESS");
    expect(setpointOf(p, "s5", "airflow").source).toBe("STARTING_GUESS");
  });

  it("does not let a hand edit of one value claim the others were adjusted", () => {
    const p = adjust(profileAt(800), baseAt("s5", "heater"), 95);
    expect(setpointOf(p, "s5", "heater").source).toBe("ADJUSTED");
    expect(setpointOf(p, "s2", "heater").source).toBe("STARTING_GUESS");
  });

  it("bumps the revision on a calibration, so a stale write is rejected", () => {
    const before = profileAt(800);
    const after = calibrate(before, baseAt("s5", "heater"), 95, "MACHINE_DEFAULT");
    expect(after.revision).toBe(before.revision + 1);
  });

  it("does not touch the profile it was given", () => {
    const before = profileAt(800);
    calibrate(before, baseAt("s5", "heater"), 95, "MACHINE_DEFAULT");
    expect(setpointOf(before, "s5", "heater").source).toBe("STARTING_GUESS");
  });

  it("tells the base sequence and an early-energy patch apart at one address", () => {
    // s6 / heater names TWO numbers: 95 in the base, 100 in the STRONGER patch.
    // They are different calibration claims and must not collide.
    const p = profileAt(800);
    expect(valueAt(p, baseAt("s6", "heater")).value).toBe(95);
    expect(valueAt(p, { kind: "EARLY_ENERGY_SETPOINT", bias: "STRONGER", stepId: "s6", channelId: "heater" }).value)
      .toBe(100);
  });

  it("writes to the container the target names, and leaves the other alone", () => {
    const strongerAtS6: CalibrationTarget = {
      kind: "EARLY_ENERGY_SETPOINT", bias: "STRONGER", stepId: "s6", channelId: "heater",
    };
    const p = calibrate(profileAt(800), strongerAtS6, 100, "MACHINE_DEFAULT");
    expect(valueAt(p, strongerAtS6).source).toBe("MACHINE_DEFAULT");
    expect(valueAt(p, baseAt("s6", "heater")).source).toBe("STARTING_GUESS");
  });

  it("refuses a target the profile has no number for", () => {
    expect(() =>
      calibrate(profileAt(800), {
        kind: "EARLY_ENERGY_SETPOINT", bias: "GENTLER", stepId: "s6", channelId: "heater",
      }, 90, "MACHINE_DEFAULT"),
    ).toThrow(/does not override/);
  });

  it("ties a charge target to the sensor that measures it", () => {
    expect(profileAt(800).charge.STRONGER.value).toEqual({
      sensorId: "beadProbe",
      value: 213,
      unit: "CELSIUS",
    });
  });

  it("holds only settings this machine can accept", () => {
    for (const p of profiles())
      for (const step of p.baseSequence)
        for (const sp of step.setpoints)
          expect(isReachable(channel(M10_CONFIG, sp.channelId), sp.value.value)).toBe(true);
  });

  it("carries a base delta BT for cup-goal offsets to compose onto", () => {
    expect(profileAt(800).deltaBtC.value).not.toBeNull();
  });

  it("holds early energy as a patch, with STANDARD empty", () => {
    const p = profileAt(800);
    expect(p.earlyEnergy.STANDARD).toEqual({ setpointOverrides: [], triggerOverrides: [] });
    expect(p.earlyEnergy.GENTLER.setpointOverrides.length).toBeGreaterThan(0);
    expect(p.earlyEnergy.GENTLER.setpointOverrides[0]!.value.source).toBe("STARTING_GUESS");
  });

  it("never lets a patch name a step the base sequence does not have", () => {
    for (const p of profiles()) {
      const ids = new Set(p.baseSequence.map((st) => st.stepId));
      for (const bias of BIASES)
        for (const o of [
          ...p.earlyEnergy[bias].setpointOverrides,
          ...p.earlyEnergy[bias].triggerOverrides,
        ])
          expect(ids.has(o.stepId)).toBe(true);
    }
  });

  it("never lets a patch name a channel that step does not set", () => {
    for (const p of profiles())
      for (const bias of BIASES)
        for (const o of p.earlyEnergy[bias].setpointOverrides)
          expect(
            stepOf(p, o.stepId).setpoints.some((sp) => sp.channelId === o.channelId),
          ).toBe(true);
  });

  it("keeps every patched value reachable on the machine too", () => {
    for (const p of profiles())
      for (const bias of BIASES)
        for (const o of p.earlyEnergy[bias].setpointOverrides)
          expect(isReachable(channel(M10_CONFIG, o.channelId), o.value.value)).toBe(true);
  });

  it("makes GENTLER lower and STRONGER higher on early energy", () => {
    const p = profileAt(800);
    const heatAt = (bias: "GENTLER" | "STRONGER", stepId: string) =>
      p.earlyEnergy[bias].setpointOverrides.find(
        (o) => o.stepId === stepId && o.channelId === "heater",
      )?.value.value;
    // s5 is at full heat in the base sequence, so GENTLER steps it down.
    expect(heatAt("GENTLER", "s5")!).toBeLessThan(100);
    // STRONGER cannot exceed the 100 ceiling, so it holds full heat one stage
    // longer instead — s6 comes down to 95 in the base sequence.
    expect(heatAt("STRONGER", "s6")).toBe(100);
  });

  it("carries the authored sequence unchanged — no value was 'corrected'", () => {
    // The airflow-increment finding that claimed 15/25/45/... were unreachable
    // was wrong. Airflow steps by 5 and every authored value stands.
    const p = profileAt(800);
    expect(setpointOf(p, "s5", "airflow").value).toBe(15);
    expect(setpointOf(p, "s7", "airflow").value).toBe(25);
    expect(setpointOf(p, "s10", "airflow").value).toBe(45);
    expect(setpointOf(p, "s16", "airflow").value).toBe(95);
  });

  it("stores WHAT MAKES EACH STEP HAPPEN, not just that it has no clock time", () => {
    // A saved plan must say what it meant without consulting run-sheet display
    // code that may since have been rewritten.
    const p = profileAt(800);
    expect(stepOf(p, "s2").trigger).toMatchObject({ kind: "TIME" });
    expect(stepOf(p, "s4").trigger).toMatchObject({ kind: "ROAST_EVENT", event: "TURNING_POINT" });
    expect(stepOf(p, "s9").trigger).toMatchObject({ kind: "ROAST_EVENT", event: "DRY_END" });
    expect(stepOf(p, "s14").trigger).toMatchObject({ kind: "ROAST_EVENT", event: "FIRST_CRACK_START" });
  });

  it("keeps a window a window, on the clock and on the probe", () => {
    // "~0:15-0:20" is not 17, and "BT ~135-140" is not 137. Collapsing either
    // would make the stored plan look more certain than the instruction was.
    const p = profileAt(800);
    expect(stepOf(p, "s3").trigger).toMatchObject({
      kind: "TIME_WINDOW", seconds: { value: { min: 15, max: 20 } },
    });
    expect(stepOf(p, "s6").trigger).toMatchObject({
      kind: "SENSOR_WINDOW", range: { value: { min: 135, max: 140 } },
    });
    expect(stepOf(p, "s8").trigger).toMatchObject({
      kind: "SENSOR_WINDOW", range: { value: { min: 158, max: 160 } },
    });
  });

  it("says WHICH PROBE a temperature trigger reads", () => {
    // Same reason a charge target does: 165 on a bead probe is not 165 on an
    // inlet probe, and a bare number invites the forbidden comparison.
    const p = profileAt(800);
    for (const step of p.baseSequence) {
      const t = step.trigger;
      if (t.kind === "SENSOR_VALUE" || t.kind === "SENSOR_WINDOW") {
        expect(t.sensorId).toBe("beadProbe");
        expect(() => assertValidTrigger(M10_CONFIG, t)).not.toThrow();
      }
    }
  });

  it("rejects a trigger reading a probe this machine does not have", () => {
    expect(() =>
      assertValidTrigger(M10_CONFIG, {
        kind: "SENSOR_VALUE", sensorId: "inletProbe", unit: "CELSIUS",
        value: { value: 198, source: "STARTING_GUESS" },
      }),
    ).toThrow(/inletProbe/);
  });

  it("expresses FC + 0:20 as an offset from the event, not an absolute time", () => {
    const p = profileAt(800);
    expect(stepOf(p, "s15").trigger).toMatchObject({
      kind: "ROAST_EVENT", event: "FIRST_CRACK_START", afterSeconds: { value: 20 },
    });
    expect(stepOf(p, "s16").trigger).toMatchObject({
      kind: "ROAST_EVENT", event: "FIRST_CRACK_START", afterSeconds: { value: 50 },
    });
  });

  it("keeps the Maillard rows as fractions, so they follow their baselines", () => {
    // Their displayed bead temperature is INTERPOLATED from this profile's
    // dry-end and first-crack baselines. A frozen number would be left behind the
    // moment either baseline is calibrated.
    const p = profileAt(800);
    expect(stepOf(p, "s10").trigger).toMatchObject({ kind: "PHASE_FRACTION", phase: "MAILLARD", fraction: { value: 0.2 } });
    expect(stepOf(p, "s13").trigger).toMatchObject({ kind: "PHASE_FRACTION", phase: "MAILLARD", fraction: { value: 0.9 } });
  });

  it("describes every trigger in words for the run sheet", () => {
    for (const step of profileAt(800).baseSequence)
      expect(describeTrigger(step.trigger)).not.toBe("");
  });

  it("keeps the drum at 80 RPM throughout, because nothing says otherwise", () => {
    const p = profileAt(800);
    for (const step of p.baseSequence)
      expect(step.setpoints.find((sp) => sp.channelId === "drum")!.value.value).toBe(80);
  });
});
