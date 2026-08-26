import { describe, expect, it } from "vitest";

import { assignProfileByHand, migrateProfile, type LegacyRoast } from "./migrate-profile";

/** What the app actually has configured. Nothing else may be assigned. */
const configured = [
  { id: "Kaleido M10:500", machineId: "m10", nominalBatchSizeG: 500 },
  { id: "Kaleido M10:600", machineId: "m10", nominalBatchSizeG: 600 },
  { id: "Kaleido M10:800", machineId: "m10", nominalBatchSizeG: 800 },
];

const legacy = (over: Partial<LegacyRoast> = {}): LegacyRoast => ({
  id: "r1",
  greenInGrams: 598,
  roasterId: "m10",
  plannedMachineId: null,
  plannedBatchSizeG: null,
  ...over,
});

describe("a weight is never a profile", () => {
  it("does not infer a profile from the recorded green weight", () => {
    expect(migrateProfile(legacy({ greenInGrams: 598 }), configured).machineBatchProfileId)
      .toBeNull();
  });

  it("does not infer one from an exact round weight either", () => {
    // 600 is not more knowable than 598. Both are what the scale said after
    // the roaster stopped pouring.
    expect(migrateProfile(legacy({ greenInGrams: 600 }), configured).machineBatchProfileId)
      .toBeNull();
  });

  it("does not infer one from the machine plus the weight", () => {
    expect(
      migrateProfile(legacy({ roasterId: "m10", greenInGrams: 600 }), configured)
        .machineBatchProfileId,
    ).toBeNull();
  });
});

describe("explicit planned intent, when it resolves to something real", () => {
  it("migrates when the planned machine and size name a configured profile", () => {
    const out = migrateProfile(
      legacy({ greenInGrams: 598, plannedMachineId: "m10", plannedBatchSizeG: 600 }),
      configured,
    );
    expect(out.machineBatchProfileId).toBe("Kaleido M10:600");
    expect(out.profileAssignedByHand).toBe(false);
  });

  it("does NOT manufacture a profile that was never configured", () => {
    // Explicit intent says what they meant. It does not conjure a
    // MachineBatchProfile that has never existed — and a phantom "m10-650"
    // would then anchor an evidence pool of its own.
    const out = migrateProfile(
      legacy({ plannedMachineId: "m10", plannedBatchSizeG: 650 }),
      configured,
    );
    expect(out.machineBatchProfileId).toBeNull();
    expect(out.unresolvedIntent).toEqual({ machineId: "m10", batchSizeGrams: 650 });
  });

  it("does not resolve a machine that no longer exists", () => {
    const out = migrateProfile(
      legacy({ plannedMachineId: "gone", plannedBatchSizeG: 600 }),
      configured,
    );
    expect(out.machineBatchProfileId).toBeNull();
    expect(out.unresolvedIntent).toEqual({ machineId: "gone", batchSizeGrams: 600 });
  });

  it("keeps the planned values as context so a human can still act on them", () => {
    const out = migrateProfile(
      legacy({ plannedMachineId: "m10", plannedBatchSizeG: 650 }),
      configured,
    );
    // "You planned 650 g on the M10" is a true statement worth keeping, even
    // though no profile matches it.
    expect(out.unresolvedIntent).not.toBeNull();
  });

  it("records nothing unresolved when only half the intent exists", () => {
    expect(
      migrateProfile(legacy({ plannedMachineId: "m10" }), configured).unresolvedIntent,
    ).toBeNull();
    expect(
      migrateProfile(legacy({ plannedBatchSizeG: 600 }), configured).unresolvedIntent,
    ).toBeNull();
  });
});

describe("a null profile is not a broken row", () => {
  it("keeps everything the roast recorded", () => {
    const out = migrateProfile(legacy({ greenInGrams: 598 }), configured);
    expect(out.greenInGrams).toBe(598);
    expect(out.id).toBe("r1");
  });

  it("accepts a profile assigned by hand later, and says so", () => {
    const out = assignProfileByHand(
      migrateProfile(legacy(), configured),
      "Kaleido M10:600",
      configured,
    );
    expect(out.machineBatchProfileId).toBe("Kaleido M10:600");
    expect(out.profileAssignedByHand).toBe(true);
  });

  it("refuses a hand assignment to a profile that does not exist", () => {
    expect(() =>
      assignProfileByHand(migrateProfile(legacy(), configured), "Kaleido M10:650", configured),
    ).toThrow(/not a configured profile/i);
  });
});
