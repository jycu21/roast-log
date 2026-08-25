import { describe, expect, it } from "vitest";

import { isReachable, channel, M10_CONFIG } from "./machine";
import { sourced } from "./number-source";
import {
  adjustSetpoint,
  authoredStartingProfiles,
  BIASES,
  calibrateSetpoint,
  setpointOf,
  stepOf,
} from "./batch-profile";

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
      expect(step.atSeconds.source).toBe("STARTING_GUESS");
      for (const sp of step.setpoints) expect(sp.value.source).toBe("STARTING_GUESS");
    }
  });

  it("lets one field be calibrated while its neighbours stay guesses", () => {
    const p = { ...profileAt(800), dryEndTempC: sourced(168, "MACHINE_DEFAULT" as const) };
    expect(p.dryEndTempC.source).toBe("MACHINE_DEFAULT");
    expect(p.charge.STANDARD.source).toBe("STARTING_GUESS");
  });

  it("lets ONE SETPOINT be calibrated without relabelling the sequence", () => {
    // Six roasts supporting "heat 75 at s5" say nothing about "air 35 at s2".
    const p = calibrateSetpoint(profileAt(800), "s5", "heater", 95, "MACHINE_DEFAULT");
    expect(setpointOf(p, "s5", "heater")).toEqual({ value: 95, source: "MACHINE_DEFAULT" });
    expect(setpointOf(p, "s2", "airflow").source).toBe("STARTING_GUESS");
    expect(setpointOf(p, "s5", "airflow").source).toBe("STARTING_GUESS");
    expect(stepOf(p, "s5").atSeconds.source).toBe("STARTING_GUESS");
  });

  it("does not let a hand edit of one value claim the others were adjusted", () => {
    const p = adjustSetpoint(profileAt(800), "s5", "heater", 95);
    expect(setpointOf(p, "s5", "heater").source).toBe("ADJUSTED");
    expect(setpointOf(p, "s2", "heater").source).toBe("STARTING_GUESS");
  });

  it("bumps the revision on a calibration, so a stale write is rejected", () => {
    const before = profileAt(800);
    const after = calibrateSetpoint(before, "s5", "heater", 95, "MACHINE_DEFAULT");
    expect(after.revision).toBe(before.revision + 1);
  });

  it("does not touch the profile it was given", () => {
    const before = profileAt(800);
    calibrateSetpoint(before, "s5", "heater", 95, "MACHINE_DEFAULT");
    expect(setpointOf(before, "s5", "heater").source).toBe("STARTING_GUESS");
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
    expect(p.earlyEnergy.STANDARD).toEqual({ setpointOverrides: [], timingOverrides: [] });
    expect(p.earlyEnergy.GENTLER.setpointOverrides.length).toBeGreaterThan(0);
    expect(p.earlyEnergy.GENTLER.setpointOverrides[0]!.value.source).toBe("STARTING_GUESS");
  });

  it("never lets a patch name a step the base sequence does not have", () => {
    for (const p of profiles()) {
      const ids = new Set(p.baseSequence.map((st) => st.stepId));
      for (const bias of BIASES)
        for (const o of [
          ...p.earlyEnergy[bias].setpointOverrides,
          ...p.earlyEnergy[bias].timingOverrides,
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

  it("keeps the drum at 80 RPM throughout, because nothing says otherwise", () => {
    const p = profileAt(800);
    for (const step of p.baseSequence)
      expect(step.setpoints.find((sp) => sp.channelId === "drum")!.value.value).toBe(80);
  });
});
