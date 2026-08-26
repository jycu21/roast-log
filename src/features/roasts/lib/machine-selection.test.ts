import { describe, expect, it } from "vitest";

import {
  planningAvailability,
  profilesForMachine,
  selectMachine,
  selectProfile,
  type QuickEntrySelection,
} from "./machine-selection";

const m10 = { id: "m10", name: "Kaleido M10", firstRoastHeuristicId: "generic-v1" };
const m2 = { id: "m2", name: "Kaleido M2", firstRoastHeuristicId: null };
const p12 = { id: "p12", name: "Probat P12", firstRoastHeuristicId: null };

const profiles = [
  { id: "m10-800", machineId: "m10", nominalBatchSizeG: 800, firstRoastHeuristicId: null },
  { id: "m10-900", machineId: "m10", nominalBatchSizeG: 900, firstRoastHeuristicId: null },
  { id: "p12-5000", machineId: "p12", nominalBatchSizeG: 5000, firstRoastHeuristicId: null },
];

/** A selection mid-flight: profile chosen, evidence back, charge adjusted. */
const inFlight: QuickEntrySelection = {
  machineId: "m10",
  machineBatchProfileId: "m10-800",
  profileRevision: 3,
  evidence: { profileId: "m10-800", deltaBtC: { low: 6, high: 7 } },
  resolvedPlan: { profileId: "m10-800", chargeTempC: 213 },
  historyVotes: [{ lotId: "l1", axis: "charge", bias: "STANDARD" }],
  chargeOverride: "GENTLER",
  earlyEnergyOverride: "STRONGER",
  // Coffee facts. These are not machine facts and must survive.
  greenLotId: "kenya",
  cupGoal: "CLARITY",
  densityGramsPerLitre: 845,
  moisturePct: 11.4,
};

describe("profiles belong to one machine", () => {
  it("offers only the selected machine's profiles", () => {
    expect(profilesForMachine(profiles, "m10").map((p) => p.id)).toEqual(["m10-800", "m10-900"]);
    expect(profilesForMachine(profiles, "p12").map((p) => p.id)).toEqual(["p12-5000"]);
  });

  it("offers none for a machine with no authored profiles", () => {
    expect(profilesForMachine(profiles, "m2")).toEqual([]);
  });

  it("refuses a profile that does not belong to the chosen machine", () => {
    expect(() => selectProfile({ ...inFlight, machineId: "p12" }, "m10-800", profiles)).toThrow(
      /does not belong/i,
    );
  });
});

describe("changing machine clears everything bound to the old one", () => {
  const after = selectMachine(inFlight, "p12");

  it("clears the profile, because it belonged to another machine", () => {
    expect(after.machineBatchProfileId).toBeNull();
    expect(after.profileRevision).toBeNull();
  });

  it("clears evidence, the resolved plan and the history votes", () => {
    expect(after.evidence).toBeNull();
    expect(after.resolvedPlan).toBeNull();
    expect(after.historyVotes).toBeNull();
  });

  it("clears manual control overrides, which were decisions about another machine", () => {
    expect(after.chargeOverride).toBeNull();
    expect(after.earlyEnergyOverride).toBeNull();
  });

  it("keeps the coffee, which is not a machine fact", () => {
    expect(after.greenLotId).toBe("kenya");
    expect(after.cupGoal).toBe("CLARITY");
    expect(after.densityGramsPerLitre).toBe(845);
    expect(after.moisturePct).toBe(11.4);
  });

  it("leaves no stale profile id anywhere in the state", () => {
    expect(JSON.stringify(after)).not.toContain("m10-800");
  });

  it("does no work when the machine did not actually change", () => {
    expect(selectMachine(inFlight, "m10")).toBe(inFlight);
  });
});

describe("changing profile within one machine clears what was bound to the old profile", () => {
  const after = selectProfile(inFlight, "m10-900", profiles);

  it("keeps the machine and takes the new profile", () => {
    expect(after.machineId).toBe("m10");
    expect(after.machineBatchProfileId).toBe("m10-900");
  });

  it("clears every number decided against the old numeric boundary", () => {
    expect(after.evidence).toBeNull();
    expect(after.resolvedPlan).toBeNull();
    expect(after.historyVotes).toBeNull();
    expect(after.profileRevision).toBeNull();
  });

  it("does not silently carry a manual override onto a different profile", () => {
    // GENTLER on the 800 g profile resolves to a different temperature than
    // GENTLER on 900 g, and the roaster chose it while looking at 800 g.
    expect(after.chargeOverride).toBeNull();
    expect(after.earlyEnergyOverride).toBeNull();
  });

  it("keeps the coffee and the cup goal", () => {
    expect(after.greenLotId).toBe("kenya");
    expect(after.cupGoal).toBe("CLARITY");
  });

  it("leaves nothing referring to the old profile", () => {
    expect(JSON.stringify(after)).not.toContain("m10-800");
  });
});

describe("a plan draft clears its profile-owned values before the next read", () => {
  const draft = {
    machineId: "m10",
    machineBatchProfileId: "m10-800",
    chargeBias: "STANDARD" as const,
    cupGoal: "OMNI" as const,
    chargeTempC: "205–207",
    drying: "5:15–5:35",
    maillard: "3:05–3:25",
    development: "1:15–1:30",
    deltaBtC: "6–7",
    referenceRoastId: "roast-at-800",
  };

  it("does not leave old numbers visible while another profile is loading", () => {
    expect(selectProfile(draft, "m10-900", profiles)).toMatchObject({
      machineBatchProfileId: "m10-900",
      chargeTempC: "",
      drying: "",
      maillard: "",
      development: "",
      deltaBtC: "",
      referenceRoastId: null,
    });
  });
});

describe("what the roaster is told when planning is unavailable", () => {
  const m10Profiles = profilesForMachine(profiles, "m10");

  it("plans when a profile is chosen and a rule exists", () => {
    expect(planningAvailability(m10, profiles[0]!, m10Profiles)).toEqual({ available: true });
  });

  it("distinguishes 'no profiles configured' from 'no rule configured'", () => {
    // Two different situations with two different fixes. Collapsing them into
    // one "unavailable" message tells the roaster nothing actionable.
    expect(planningAvailability(m2, null, [])).toEqual({
      available: false,
      reason: "NO_PROFILES",
      message:
        "No batch profiles configured yet. You can still log a roast, but automatic planning is unavailable.",
    });

    const profiledButRuleless = { id: "p12-5000", machineId: "p12", nominalBatchSizeG: 5000, firstRoastHeuristicId: null };
    expect(planningAvailability(p12, profiledButRuleless, [profiledButRuleless])).toEqual({
      available: false,
      reason: "NO_HEURISTIC",
      message:
        "Batch profile available, but no first-roast rule is configured for this machine.",
    });
  });

  it("asks for a batch profile when the machine has some and none is chosen", () => {
    expect(planningAvailability(m10, null, m10Profiles)).toMatchObject({ reason: "NO_PROFILE_SELECTED" });
  });

  it("lets a profile opt into a rule its machine does not have", () => {
    const opted = { id: "p12-5000", machineId: "p12", nominalBatchSizeG: 5000, firstRoastHeuristicId: "generic-v1" };
    expect(planningAvailability(p12, opted, [opted])).toEqual({ available: true });
  });
});

describe("the switching sequence, end to end", () => {
  // The class of bug this exists to catch: React state looks right on screen
  // while an old derived object survives underneath and is read by the next
  // request. Every step below is one the roaster actually performs.
  it("carries nothing from m10-800 across to m10-900", () => {
    // 1. choose M10 / 800 g
    const empty: QuickEntrySelection = {
      machineId: null, machineBatchProfileId: null, profileRevision: null,
      evidence: null, resolvedPlan: null, historyVotes: null,
      chargeOverride: null, earlyEnergyOverride: null,
      greenLotId: "kenya", cupGoal: "OMNI",
      densityGramsPerLitre: 845, moisturePct: 11.4,
    };
    let state = selectProfile(selectMachine(empty, "m10"), "m10-800", profiles);

    // 2. evidence request fires with profileId = m10-800
    const requestedWith = (s: QuickEntrySelection) => s.machineBatchProfileId;
    expect(requestedWith(state)).toBe("m10-800");
    state = { ...state, profileRevision: 3, evidence: { profileId: "m10-800", deltaBtC: { low: 6, high: 7 } } };

    // 3. manually adjust first charge
    state = { ...state, chargeOverride: "GENTLER" };

    // 4. switch to M10 / 900 g
    state = selectProfile(state, "m10-900", profiles);

    // 5. no m10-800 evidence remains, anywhere
    expect(state.evidence).toBeNull();
    expect(JSON.stringify(state)).not.toContain("m10-800");

    // 6. the old manual override is not silently applied to 900 g
    expect(state.chargeOverride).toBeNull();

    // 7. the next request uses only m10-900
    expect(requestedWith(state)).toBe("m10-900");

    // and the coffee is still the coffee
    expect(state.greenLotId).toBe("kenya");
    expect(state.densityGramsPerLitre).toBe(845);
  });

  it("passes the profile IDENTITY downstream, never a batch size to look up again", () => {
    // The roaster already chose the profile. Handing 800 to something that then
    // goes and finds "the 800 g profile" reintroduces exactly the inference the
    // architecture forbids — and picks the wrong machine's profile the moment
    // two machines both have one at that size.
    const blank: QuickEntrySelection = {
      machineId: null, machineBatchProfileId: null, profileRevision: null,
      evidence: null, resolvedPlan: null, historyVotes: null,
      chargeOverride: null, earlyEnergyOverride: null,
      greenLotId: null, cupGoal: "OMNI",
      densityGramsPerLitre: null, moisturePct: null,
    };
    const state = selectProfile(selectMachine(blank, "m10"), "m10-800", profiles);
    expect(state).not.toHaveProperty("batchSizeGrams");
    expect(state).not.toHaveProperty("nominalBatchSizeG");
    expect(state.machineBatchProfileId).toBe("m10-800");
  });
});
