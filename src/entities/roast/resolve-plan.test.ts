import { describe, expect, it } from "vitest";

import { M10_CONFIG } from "./machine";
import { authoredStartingProfiles, type MachineBatchProfile } from "./batch-profile";
import { sourced } from "./number-source";
import { GENERIC_V1 } from "./generic-v1";
import { CUP_GOAL_OFFSETS } from "./cup-goal";
import {
  resolvePlan,
  sourceOf,
  stepById,
  type ResolveFromProfileInput,
} from "./resolve-plan";

const profileAt = (g: number) => {
  const p = authoredStartingProfiles(M10_CONFIG).find((x) => x.nominalBatchSizeG === g);
  if (!p) throw new Error(`no profile at ${g} g`);
  return p;
};

const OMNI = CUP_GOAL_OFFSETS.OMNI;
const MILK = CUP_GOAL_OFFSETS.MILK;

const resolve = (over: Partial<ResolveFromProfileInput> = {}) =>
  resolvePlan({
    machine: M10_CONFIG,
    profile: profileAt(800),
    chargeBias: "STANDARD",
    earlyEnergyBias: "STANDARD",
    cupGoal: OMNI,
    heuristic: GENERIC_V1,
    ...over,
  });

const heatAt = (r: ReturnType<typeof resolve>, stepId: string) =>
  stepById(r.resolvedSequence, stepId).setpoints.find((s) => s.channelId === "heater")!.value;

describe("the resolution order", () => {
  it("keeps STANDARD identical to the base sequence", () => {
    const s = resolve();
    expect(s.resolvedSequence.map((x) => x.stepId)).toEqual(
      profileAt(800).baseSequence.map((x) => x.stepId),
    );
    expect(heatAt(s, "s6")).toBe(95);
  });

  it("makes each early-energy bias change the driven behaviour", () => {
    const g = resolve({ earlyEnergyBias: "GENTLER" });
    const s = resolve({ earlyEnergyBias: "STANDARD" });
    const t = resolve({ earlyEnergyBias: "STRONGER" });

    expect(heatAt(g, "s5")).toBeLessThan(heatAt(s, "s5")!);
    // STRONGER cannot exceed the machine's real 100 ceiling, so it holds full
    // heat one stage longer by bringing the next step back up.
    expect(heatAt(t, "s6")).toBeGreaterThan(heatAt(s, "s6")!);
    expect(heatAt(t, "s6")).toBe(100);
  });

  it("hands out an executable sequence with no labels on it", () => {
    // s1 Preheat sets no heater value at all, which is why this reads s2.
    const s = resolve();
    const charge = stepById(s.resolvedSequence, "s2").setpoints[0]!;
    expect(charge.value).toEqual(expect.any(Number));
    expect(charge).not.toHaveProperty("source");
    expect(charge).toEqual({ channelId: "heater", value: 40 });
  });

  it("keeps a channel this step deliberately does not set as null", () => {
    // Preheat has no heater setting. Null here means "leave it", and it is not
    // the same as a missing channel — the drum and airflow are both set.
    const s = resolve();
    expect(stepById(s.resolvedSequence, "s1").setpoints).toEqual([
      { channelId: "heater", value: null },
      { channelId: "airflow", value: 20 },
      { channelId: "drum", value: 80 },
    ]);
  });

  it("resolves the charge target for the chosen bias, sensor and all", () => {
    expect(resolve({ chargeBias: "STRONGER" }).resolvedCharge).toEqual({
      sensorId: "beadProbe",
      value: 213,
      unit: "CELSIUS",
    });
  });
});

describe("the profile is not touched", () => {
  it("leaves the live profile object byte-identical", () => {
    const profile = profileAt(800);
    const before = structuredClone(profile);
    resolve({ profile, earlyEnergyBias: "STRONGER", cupGoal: MILK });
    expect(profile).toEqual(before);
  });

  it("does not replace a phase fraction with its resolved cue in place", () => {
    // The tempting implementation. 3b's serializer tests protect storage; this
    // protects the live object, which every later plan in the session reads.
    const profile = profileAt(800);
    resolve({ profile });
    expect(stepById(profile.baseSequence, "s11").trigger).toMatchObject({
      kind: "PHASE_FRACTION",
      phase: "MAILLARD",
      fraction: { value: 0.45 },
    });
  });

  it("carries the semantic trigger into the resolved plan, unresolved", () => {
    const s = resolve();
    expect(stepById(s.resolvedSequence, "s4").trigger).toMatchObject({
      kind: "ROAST_EVENT",
      event: "TURNING_POINT",
    });
    expect(stepById(s.resolvedSequence, "s15").trigger).toMatchObject({
      afterSeconds: { value: 20 },
    });
  });

  it("snapshots the derived cue BESIDE the trigger, with its inputs", () => {
    const s = resolve();
    const cue = s.resolvedCues.find((c) => c.stepId === "s11");
    expect(cue).toMatchObject({
      kind: "TEMPERATURE",
      sensorId: "beadProbe",
      source: "STARTING_GUESS",
    });
    expect(cue!.inputs).toEqual([
      { name: "dryEndTempC", value: 165, source: "STARTING_GUESS" },
      { name: "firstCrackTempC", value: 193, source: "STARTING_GUESS" },
    ]);
  });
});

describe("a trigger override may not change what KIND of thing fires a step", () => {
  const withOverride = (p: MachineBatchProfile, stepId: string, trigger: unknown) => ({
    ...p,
    earlyEnergy: {
      ...p.earlyEnergy,
      GENTLER: {
        ...p.earlyEnergy.GENTLER,
        triggerOverrides: [{ stepId, trigger }],
      },
    },
  }) as MachineBatchProfile;

  it("retimes a clock trigger, which is the case it exists for", () => {
    const p = withOverride(profileAt(800), "s2", {
      kind: "TIME",
      atSeconds: sourced(10, "STARTING_GUESS"),
    });
    const out = resolvePlan({
      machine: M10_CONFIG, profile: p, chargeBias: "STANDARD",
      earlyEnergyBias: "GENTLER", cupGoal: OMNI, heuristic: GENERIC_V1,
    });
    expect(stepById(out.resolvedSequence, "s2").trigger).toMatchObject({
      kind: "TIME", atSeconds: { value: 10 },
    });
  });

  it("REFUSES to turn a phase fraction into a clock time", () => {
    // The semantic-trigger version of null + 20 becoming 20. "45% through
    // Maillard" and "at 0:45" are not the same instruction, and silently
    // swapping one for the other fabricates a roast nobody planned.
    const p = withOverride(profileAt(800), "s11", {
      kind: "TIME",
      atSeconds: sourced(45, "STARTING_GUESS"),
    });
    expect(() =>
      resolvePlan({
        machine: M10_CONFIG, profile: p, chargeBias: "STANDARD",
        earlyEnergyBias: "GENTLER", cupGoal: OMNI, heuristic: GENERIC_V1,
      }),
    ).toThrow(/PHASE_FRACTION.*TIME|cannot replace/i);
  });

  it("REFUSES to turn a sensor window into a sensor point", () => {
    const p = withOverride(profileAt(800), "s6", {
      kind: "SENSOR_VALUE", sensorId: "beadProbe", unit: "CELSIUS",
      value: sourced(137, "STARTING_GUESS"),
    });
    expect(() =>
      resolvePlan({
        machine: M10_CONFIG, profile: p, chargeBias: "STANDARD",
        earlyEnergyBias: "GENTLER", cupGoal: OMNI, heuristic: GENERIC_V1,
      }),
    ).toThrow(/cannot replace/i);
  });

  it("narrows a window to a narrower window, which is the same kind of claim", () => {
    const p = withOverride(profileAt(800), "s6", {
      kind: "SENSOR_WINDOW", sensorId: "beadProbe", unit: "CELSIUS",
      range: sourced({ min: 136, max: 139 }, "MEASURED"),
    });
    const out = resolvePlan({
      machine: M10_CONFIG, profile: p, chargeBias: "STANDARD",
      earlyEnergyBias: "GENTLER", cupGoal: OMNI, heuristic: GENERIC_V1,
    });
    expect(stepById(out.resolvedSequence, "s6").trigger).toMatchObject({
      kind: "SENSOR_WINDOW", range: { value: { min: 136, max: 139 } },
    });
  });
});

describe("validation happens AFTER composition, not before", () => {
  const withSetpointOverride = (value: number) => {
    const p = profileAt(800);
    return {
      ...p,
      earlyEnergy: {
        ...p.earlyEnergy,
        STRONGER: {
          ...p.earlyEnergy.STRONGER,
          setpointOverrides: [
            { stepId: "s6", channelId: "heater", value: sourced(value, "STARTING_GUESS") },
          ],
        },
      },
    };
  };

  it("fails on a valid base with an unreachable patch", () => {
    // Easy mistake: validate the profile, then trust the patch because it came
    // from the same profile. 103 is not on the heater's 5-step grid.
    expect(() =>
      resolvePlan({
        machine: M10_CONFIG, profile: withSetpointOverride(103), chargeBias: "STANDARD",
        earlyEnergyBias: "STRONGER", cupGoal: OMNI, heuristic: GENERIC_V1,
      }),
    ).toThrow(/heater.*103|103.*heater/);
  });

  it("does not fail when the same bad patch is not the one selected", () => {
    expect(() =>
      resolvePlan({
        machine: M10_CONFIG, profile: withSetpointOverride(103), chargeBias: "STANDARD",
        earlyEnergyBias: "STANDARD", cupGoal: OMNI, heuristic: GENERIC_V1,
      }),
    ).not.toThrow();
  });

  it("fails on a patch naming a channel that step does not set", () => {
    const p = profileAt(800);
    const bad = {
      ...p,
      earlyEnergy: {
        ...p.earlyEnergy,
        STRONGER: {
          ...p.earlyEnergy.STRONGER,
          setpointOverrides: [
            { stepId: "s6", channelId: "exhaust", value: sourced(50, "STARTING_GUESS") },
          ],
        },
      },
    };
    expect(() =>
      resolvePlan({
        machine: M10_CONFIG, profile: bad, chargeBias: "STANDARD",
        earlyEnergyBias: "STRONGER", cupGoal: OMNI, heuristic: GENERIC_V1,
      }),
    ).toThrow(/exhaust/);
  });

  it("fails on a charge target reading a probe this machine lacks", () => {
    const p = profileAt(800);
    const bad = {
      ...p,
      charge: {
        ...p.charge,
        STANDARD: sourced({ sensorId: "inletProbe", value: 198, unit: "CELSIUS" as const }, "STARTING_GUESS"),
      },
    };
    expect(() =>
      resolvePlan({
        machine: M10_CONFIG, profile: bad, chargeBias: "STANDARD",
        earlyEnergyBias: "STANDARD", cupGoal: OMNI, heuristic: GENERIC_V1,
      }),
    ).toThrow(/inletProbe/);
  });
});

describe("a patch's source wins for the value it replaced, and only that", () => {
  it("carries the OVERRIDE's source, not the base leaf's", () => {
    // Otherwise the run sheet shows 100 labelled "starting guess" and nobody
    // can find out where it really came from.
    const p = profileAt(800);
    const adjusted = {
      ...p,
      earlyEnergy: {
        ...p.earlyEnergy,
        STRONGER: {
          ...p.earlyEnergy.STRONGER,
          setpointOverrides: [
            { stepId: "s6", channelId: "heater", value: sourced(100, "ADJUSTED") },
          ],
        },
      },
    };
    const out = resolvePlan({
      machine: M10_CONFIG, profile: adjusted, chargeBias: "STANDARD",
      earlyEnergyBias: "STRONGER", cupGoal: OMNI, heuristic: GENERIC_V1,
    });
    expect(sourceOf(out, "s6", "heater")).toMatchObject({
      source: "ADJUSTED",
      fromBias: "STRONGER",
    });
    // The neighbour it did not touch keeps the base's own label.
    expect(sourceOf(out, "s6", "airflow")).toMatchObject({ source: "STARTING_GUESS" });
    expect(sourceOf(out, "s6", "airflow").fromBias).toBeUndefined();
  });

  it("preserves the base leaf exactly under an empty STANDARD patch", () => {
    const out = resolve({ earlyEnergyBias: "STANDARD" });
    expect(sourceOf(out, "s6", "heater")).toMatchObject({ source: "STARTING_GUESS" });
    expect(sourceOf(out, "s6", "heater").fromBias).toBeUndefined();
  });

  it("carries a source for every resolved number", () => {
    const out = resolve();
    const numbers = out.resolvedSequence.flatMap((s) => s.setpoints).length;
    expect(out.resolvedSources).toHaveLength(numbers);
  });
});

describe("a cup goal changes aims, never machine controls", () => {
  it("leaves the sequence and the charge byte-identical", () => {
    const omni = resolve({ cupGoal: OMNI });
    const milk = resolve({ cupGoal: MILK });

    expect(milk.resolvedSequence).toEqual(omni.resolvedSequence);
    expect(milk.resolvedCharge).toEqual(omni.resolvedCharge);
    expect(milk.resolvedSources).toEqual(omni.resolvedSources);
  });

  it("moves only the target windows", () => {
    const omni = resolve({ cupGoal: OMNI });
    const milk = resolve({ cupGoal: MILK });

    expect(milk.resolvedTargets.developmentSeconds).not.toEqual(
      omni.resolvedTargets.developmentSeconds,
    );
    expect(milk.resolvedTargets.deltaBtC).not.toEqual(omni.resolvedTargets.deltaBtC);
    // Drying has no offset: no cup goal claims to move it.
    expect(milk.resolvedTargets.dryingSeconds).toEqual(omni.resolvedTargets.dryingSeconds);
  });

  it("composes onto the profile's own base, not onto a constant", () => {
    const wide = { ...profileAt(800), developmentSeconds: sourced({ min: 100, max: 120 }, "MEASURED" as const) };
    const out = resolve({ profile: wide, cupGoal: MILK });
    // MILK development offsets are +10 low and +5 high — each bound its own.
    expect(out.resolvedTargets.developmentSeconds).toEqual({ min: 110, max: 125 });
  });
});

describe("the snapshot is the plan", () => {
  it("records the profile revision and the heuristic version that made it", () => {
    const out = resolve();
    expect(out.profileRevision).toBe(0);
    expect(out.heuristicId).toBe("generic-v1");
    expect(out.heuristicVersion).toBe(GENERIC_V1.version);
  });

  it("still says 1.0.0 after the policy moves on", () => {
    // The record explains the decision that happened, not the rule that exists
    // today. Same principle as the profile revision snapshot.
    const old = resolve({ heuristic: { ...GENERIC_V1, version: "1.0.0" } });
    const fresh = resolve({ heuristic: { ...GENERIC_V1, version: "2.0.0" } });
    expect(old.heuristicVersion).toBe("1.0.0");
    expect(fresh.heuristicVersion).toBe("2.0.0");
    expect(old.heuristicVersion).toBe("1.0.0"); // unchanged by the later resolve
  });

  it("is frozen, so nothing downstream can edit it", () => {
    const out = resolve();
    expect(Object.isFrozen(out)).toBe(true);
    expect(Object.isFrozen(out.resolvedSequence)).toBe(true);
  });

  it("keeps the machine's channels and sensors as they were", () => {
    const out = resolve();
    expect(out.machineSnapshot.controlChannels).toEqual(M10_CONFIG.controlChannels);
    expect(out.machineSnapshot.sensors).toEqual(M10_CONFIG.sensors);
  });

  it("snapshots thermal expectations with their evidence labels", () => {
    const original = {
      ...profileAt(800),
      dryEndTempC: sourced(171, "ADJUSTED"),
      firstCrackTempC: sourced(201, "STARTING_GUESS"),
    };
    const out = resolve({ profile: original });
    expect(out.thermalExpectations).toMatchObject({
      dryEndTempC: { value: 171, source: "ADJUSTED" },
      firstCrackTempC: { value: 201, source: "STARTING_GUESS" },
    });

    const later = resolve({ profile: { ...original, dryEndTempC: sourced(174, "MEASURED") } });
    expect(later.thermalExpectations.dryEndTempC.value).toBe(174);
    expect(out.thermalExpectations.dryEndTempC.value).toBe(171);
  });
});
