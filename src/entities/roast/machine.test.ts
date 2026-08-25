import { describe, expect, it } from "vitest";

import {
  assertValidChargeTarget,
  assertValidTrait,
  canGenerateFirstRoastPlan,
  channel,
  effectiveHeuristicId,
  isReachable,
  M10_CONFIG,
  M2_CONFIG,
  PROBAT_P12_CONFIG,
  type MachineTrait,
} from "./machine";

const m10Profile800 = { firstRoastHeuristicId: null };

describe("machine control channels", () => {
  it("validates a setpoint against the channel's own increment", () => {
    const heat = channel(M10_CONFIG, "heater");
    const air = channel(M10_CONFIG, "airflow");
    expect(isReachable(heat, 45)).toBe(true);
    expect(isReachable(heat, 47)).toBe(false);
    // Airflow steps by 5, verified on the machine. 45 IS reachable.
    expect(isReachable(air, 45)).toBe(true);
    expect(isReachable(air, 47)).toBe(false);
  });

  it("configures the M10 as verified on the machine", () => {
    expect(channel(M10_CONFIG, "heater")).toMatchObject({ role: "ENERGY_INPUT", unit: "PERCENT", increment: 5 });
    expect(channel(M10_CONFIG, "airflow")).toMatchObject({ role: "AIRFLOW", unit: "PERCENT", increment: 5 });
    expect(channel(M10_CONFIG, "drum")).toMatchObject({ role: "AGITATION", unit: "RPM", increment: 10 });
  });

  it("leaves unverified drum limits null rather than inventing them", () => {
    expect(channel(M10_CONFIG, "drum").min).toBeNull();
    expect(channel(M10_CONFIG, "drum").max).toBeNull();
  });

  it("does not reject a value floating-point division cannot represent", () => {
    // 2.9 / 0.1 === 28.999999999999996, so an exact equality test rejects a
    // setting the machine can really produce. 3.2 / 0.1 lands exactly on 32 —
    // the failure is real but sparse, so the case has to be chosen, not guessed.
    const gas = { min: 0, max: 5, increment: 0.1 };
    expect(isReachable(gas, 2.9)).toBe(true);
    expect(isReachable(gas, 0.7)).toBe(true);
    expect(isReachable(gas, 2.95)).toBe(false);
  });

  it("rejects a value outside a verified range", () => {
    expect(isReachable(channel(M10_CONFIG, "heater"), 105)).toBe(false);
  });

  it("stores a heating architecture nobody has named yet", () => {
    const t: MachineTrait = { type: "OTHER", label: "counter-rotating induction" };
    expect(() => assertValidTrait(t)).not.toThrow();
    expect(() => assertValidTrait({ type: "OTHER" })).toThrow(/label/);
  });
});

describe("sensors", () => {
  it("gives the M10 exactly the one probe that has been verified", () => {
    expect(M10_CONFIG.sensors).toEqual([
      { id: "beadProbe", label: "Bead probe", kind: "BEAN_TEMP", unit: "CELSIUS" },
    ]);
  });

  it("rejects a charge target naming a sensor the machine does not have", () => {
    expect(() =>
      assertValidChargeTarget(M10_CONFIG, { sensorId: "inletProbe", value: 198, unit: "CELSIUS" }),
    ).toThrow(/inletProbe/);
  });

  it("rejects a charge target whose unit disagrees with its sensor", () => {
    expect(() =>
      assertValidChargeTarget(M10_CONFIG, { sensorId: "beadProbe", value: 411, unit: "OTHER" }),
    ).toThrow(/unit/i);
  });

  it("accepts a different machine reading a completely different sensor", () => {
    const gasDrum = {
      name: "Hypothetical 5 kg gas drum",
      sensors: [{ id: "inletProbe", label: "Inlet probe", kind: "INLET_TEMP", unit: "CELSIUS" }] as const,
    };
    expect(() =>
      assertValidChargeTarget(gasDrum, { sensorId: "inletProbe", value: 198, unit: "CELSIUS" }),
    ).not.toThrow();
    // ...and that same target is meaningless on the M10.
    expect(() =>
      assertValidChargeTarget(M10_CONFIG, { sensorId: "inletProbe", value: 198, unit: "CELSIUS" }),
    ).toThrow();
  });
});

describe("first-roast planning is a capability, not an entitlement", () => {
  it("plans on the M10, which has a profile and a chosen rule", () => {
    expect(canGenerateFirstRoastPlan(M10_CONFIG, m10Profile800)).toBe(true);
  });

  it("does not plan on a machine with no heuristic configured", () => {
    expect(M2_CONFIG.firstRoastHeuristicId).toBeNull();
    expect(PROBAT_P12_CONFIG.firstRoastHeuristicId).toBeNull();
    expect(canGenerateFirstRoastPlan(M2_CONFIG, null)).toBe(false);
    expect(canGenerateFirstRoastPlan(M2_CONFIG, m10Profile800)).toBe(false);
  });

  it("does not plan when a rule exists but no profile does", () => {
    expect(canGenerateFirstRoastPlan(M10_CONFIG, null)).toBe(false);
  });

  it("lets a profile pick a different family from its machine", () => {
    const p = { firstRoastHeuristicId: "some-other-v1" };
    expect(effectiveHeuristicId(M10_CONFIG, p)).toBe("some-other-v1");
  });

  it("still logs roasts on a machine that cannot plan", () => {
    expect(M2_CONFIG.active).toBe(true);
    expect(PROBAT_P12_CONFIG.active).toBe(true);
  });
});
