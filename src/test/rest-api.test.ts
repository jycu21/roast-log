import { beforeEach, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";

import { CUP_GOAL_OFFSETS } from "../entities/roast/cup-goal";
import type { MachineBatchProfile } from "../entities/roast/batch-profile";
import { GENERIC_V1 } from "../entities/roast/generic-v1";
import { M10_CONFIG } from "../entities/roast/machine";
import { resolvePlan } from "../entities/roast/resolve-plan";
import { api } from "../shared/api/client";
import {
  db,
  planningHistoryStore,
  profileStore,
  resetDb,
} from "./db";
import { server } from "./server";

/**
 * The first REST vertical slice, exercised end to end through MSW.
 *
 * Calibration is the endpoint worth proving first because it carries
 * everything the transport must not flatten: profile identity, an optimistic
 * revision, a deep target, the protected promotion, and refusals a caller has
 * to be able to tell apart.
 */
beforeEach(() => resetDb());

const reviewOnlyPriorReasons = (profile: MachineBatchProfile) => [{
  reasonId: "M10_V1_RETAIN_AUTHORED_TRIGGERS" as const,
  reason: "REST persistence fixture only; no numeric prior is approved here.",
  source: "STARTING_GUESS" as const,
  targets: [{
    kind: "BASE_TRIGGER" as const,
    stepId: "s4",
    value: profile.baseSequence.find((step) => step.stepId === "s4")!.trigger,
  }],
  inputFields: ["machine", "nominalBatchSizeG"] as const,
}];

describe("machines and profiles", () => {
  it("lists machines with their channels and planning capability", async () => {
    const machines = await api.machines();
    const m10 = machines.find((m) => m.name === "Kaleido M10")!;

    expect(m10.firstRoastHeuristicId).toBe("generic-v1");
    expect(m10.controlChannels.map((c) => c.label)).toEqual(["Heat", "Air", "Drum"]);
    expect(m10.sensors.map((s) => s.id)).toEqual(["beadProbe"]);
  });

  it("says a machine has no first-roast rule rather than inventing one", async () => {
    const machines = await api.machines();
    for (const name of ["Kaleido M2", "Probat P12"]) {
      expect(machines.find((m) => m.name === name)!.firstRoastHeuristicId).toBeNull();
    }
    // The M2 is in service and simply has no rule configured. Being unable to
    // plan is not the same as being retired — the P12 is seeded inactive, and
    // the two facts must not be read off each other.
    expect(machines.find((m) => m.name === "Kaleido M2")!.active).toBe(true);
    expect(machines.find((m) => m.name === "Probat P12")!.active).toBe(false);
  });

  it("returns a machine's own profiles, and nobody else's", async () => {
    const machines = await api.machines();
    const m10 = machines.find((m) => m.name === "Kaleido M10")!;
    const m2 = machines.find((m) => m.name === "Kaleido M2")!;

    const profiles = await api.profilesFor(m10.id);
    expect(profiles.map((p) => p.nominalBatchSizeG)).toEqual([500, 600, 700, 800, 900, 1000]);
    expect(profiles.every((p) => p.machineId === m10.id)).toBe(true);

    // Empty, not an error: nobody has authored a profile for the M2.
    expect(await api.profilesFor(m2.id)).toEqual([]);
  });

  it("refuses a machine that does not exist, with a code", async () => {
    await expect(api.profilesFor("nope")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects a successful response that does not match the full profile contract", async () => {
    server.use(
      http.get("/api/profiles/:profileId", () =>
        HttpResponse.json({
          id: "Kaleido M10:600",
          machineId: "1",
          nominalBatchSizeG: 600,
          revision: 0,
          firstRoastHeuristicId: null,
          // Deliberately missing the numeric profile state.
        }),
      ),
    );

    await expect(api.profile("Kaleido M10:600")).rejects.toThrow(
      /did not match its contract/i,
    );
  });

  it("reads persisted batch-prior metadata and never regenerates it", async () => {
    const current = profileStore.byId("Kaleido M10:800")!;
    profileStore.replace({
      ...current,
      batchPrior: {
        materialization: {
          model: { id: "m10-batch-prior-v1", version: "review-fixture" },
          machineId: M10_CONFIG.name,
          machineBatchProfileId: current.id,
          profileRevisionAtMaterialization: current.revision,
          nominalBatchSizeG: current.nominalBatchSizeG,
          materializedAt: "2026-08-27T00:00:00.000Z",
          reasons: reviewOnlyPriorReasons(current),
        },
        adoptionHistory: [],
      },
    });

    const first = await api.profile(current.id);
    await api.resolvePlan({
      machineBatchProfileId: current.id,
      greenLotId: "lot-kenya-kiambu-aa",
      cupGoal: "OMNI",
    });
    const second = await api.profile(current.id);
    expect(second.batchPrior).toEqual(first.batchPrior);
    expect(second.batchPrior?.materialization.materializedAt)
      .toBe("2026-08-27T00:00:00.000Z");
  });

  it("rejects batch-prior authorship that violates the REST Zod contract", async () => {
    const current = profileStore.byId("Kaleido M10:800")!;
    server.use(
      http.get("/api/profiles/:profileId", () => HttpResponse.json({
        ...current,
        batchPrior: {
          materialization: {
            model: { id: "m10-batch-prior-v1", version: "bad-wire" },
            machineId: M10_CONFIG.name,
            machineBatchProfileId: current.id,
            profileRevisionAtMaterialization: current.revision,
            nominalBatchSizeG: current.nominalBatchSizeG,
            materializedAt: "2026-08-27T00:00:00.000Z",
            reasons: [{
              ...reviewOnlyPriorReasons(current)[0],
              source: "MACHINE_DEFAULT",
            }],
          },
          adoptionHistory: [],
        },
      })),
    );
    await expect(api.profile(current.id)).rejects.toThrow(/did not match its contract/i);
  });
});

describe("the protected calibration path", () => {
  const evidenceReviewed = {
    measurement: "FIRST_CRACK_TEMP_C",
    n: 8,
    distinctLots: 3,
    values: [192, 193, 193, 194],
  };

  it("promotes one number and bumps the revision", async () => {
    const before = await api.profile("Kaleido M10:800");
    const { profile, record } = await api.approveCalibration("Kaleido M10:800", {
      revision: before.revision,
      target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
      proposedValue: 95,
      evidenceReviewed,
    });

    expect(profile.revision).toBe(before.revision + 1);
    expect(record.approvedSource).toBe("MACHINE_DEFAULT");
    expect(record.approvedValue).toBe(95);
    expect(record.previousValue).toBe(100);
    expect(record.targetPath).toBe("base sequence · s5 · heater");
  });

  it("PERSISTS it — the next read sees the new revision", async () => {
    // The failure this catches: profiles regenerated per request, so the write
    // looks as if it worked and vanishes.
    await api.approveCalibration("Kaleido M10:800", {
      revision: 0,
      target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
      proposedValue: 95,
      evidenceReviewed,
    });
    const persisted = await api.profile("Kaleido M10:800");
    expect(persisted.revision).toBe(1);
    expect(
      persisted.baseSequence
        .find((step) => step.stepId === "s5")
        ?.setpoints.find((setpoint) => setpoint.channelId === "heater")?.value,
    ).toEqual({ value: 95, source: "MACHINE_DEFAULT" });
  });

  it("leaves every other profile alone", async () => {
    await api.approveCalibration("Kaleido M10:800", {
      revision: 0,
      target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
      proposedValue: 95,
      evidenceReviewed,
    });
    expect((await api.profile("Kaleido M10:700")).revision).toBe(0);
  });

  it("carries a DEEP target through the wire intact", async () => {
    // s6/heater names two numbers: 95 in the base, 100 in the STRONGER patch.
    // If the container were lost in transport they would collide.
    const { record } = await api.approveCalibration("Kaleido M10:800", {
      revision: 0,
      target: { kind: "EARLY_ENERGY_SETPOINT", bias: "STRONGER", stepId: "s6", channelId: "heater" },
      proposedValue: 100,
      evidenceReviewed,
    });
    expect(record.targetPath).toBe("STRONGER early energy · s6 · heater");
    expect(record.previousValue).toBe(100);
  });

  it("rejects a stale revision with a code that says to reload", async () => {
    await api.approveCalibration("Kaleido M10:800", {
      revision: 0,
      target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
      proposedValue: 95,
      evidenceReviewed,
    });

    await expect(
      api.approveCalibration("Kaleido M10:800", {
        revision: 0,
        target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
        proposedValue: 90,
        evidenceReviewed,
      }),
    ).rejects.toMatchObject({ code: "STALE_REVISION", status: 409 });
  });

  it("tells a stale revision apart from a target that does not exist", async () => {
    // Different fixes: one means reload the review, the other means the
    // profile has no such number and reloading will not help.
    await expect(
      api.approveCalibration("Kaleido M10:800", {
        revision: 0,
        target: { kind: "EARLY_ENERGY_SETPOINT", bias: "GENTLER", stepId: "s6", channelId: "heater" },
        proposedValue: 90,
        evidenceReviewed,
      }),
    ).rejects.toMatchObject({ code: "INVALID_TARGET", status: 422 });
  });

  it("refuses a malformed request before it reaches the domain", async () => {
    await expect(
      api.approveCalibration("Kaleido M10:800", {
        revision: 0,
        // @ts-expect-error deliberately wrong: no such target kind.
        target: { kind: "WHATEVER" },
        proposedValue: 95,
        evidenceReviewed,
      }),
    ).rejects.toBeInstanceOf(Error);
  });

  it("refuses a profile that does not exist", async () => {
    await expect(
      api.approveCalibration("Kaleido M10:650", {
        revision: 0,
        target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
        proposedValue: 95,
        evidenceReviewed,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("POST /api/plans/resolve", () => {
  it("composes the application operation into a complete immutable decision snapshot", async () => {
    const result = await api.resolvePlan({
      machineBatchProfileId: "Kaleido M10:800",
      greenLotId: "lot-kenya-kiambu-aa",
      cupGoal: "CLARITY",
    });

    expect(result.status).toBe("RESOLVED");
    expect(result.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(result.decision).toMatchObject({
      heuristicId: GENERIC_V1.id,
      heuristicVersion: GENERIC_V1.version,
      machineBatchProfileId: "Kaleido M10:800",
      cupGoal: "CLARITY",
      initialChargeBias: "STRONGER",
      finalChargeBias: "STRONGER",
    });
    expect(result.resolvedPlan?.resolvedCharge).toEqual({
      sensorId: "beadProbe",
      value: 213,
      unit: "CELSIUS",
    });
    expect(result.resolvedPlan?.resolvedChargeSource).toBe("STARTING_GUESS");
    expect(result.resolvedPlan?.resolvedSequence.some(
      (step) => step.trigger.kind === "PHASE_FRACTION",
    )).toBe(true);
    expect(result.resolvedPlan?.resolvedCues.length).toBeGreaterThan(0);
    expect(result.resolvedPlan?.resolvedTargets.sources.developmentSeconds)
      .toBe("STARTING_GUESS");
    // The Kenya history is real but all of it is on 600 g. It stays narrative
    // and does not stop a first plan on the explicitly selected 800 g profile.
    expect(result.sameLotHistory.length).toBeGreaterThan(0);
    expect(result.sameLotHistory.every((entry) => !entry.usable)).toBe(true);
  });

  it("snapshots prior metadata instead of reading a later profile version", async () => {
    const current = profileStore.byId("Kaleido M10:800")!;
    const withPrior = {
      ...current,
      batchPrior: {
        materialization: {
          model: { id: "m10-batch-prior-v1", version: "v1" },
          machineId: M10_CONFIG.name,
          machineBatchProfileId: current.id,
          profileRevisionAtMaterialization: current.revision,
          nominalBatchSizeG: current.nominalBatchSizeG,
          materializedAt: "2026-08-27T00:00:00.000Z",
          reasons: reviewOnlyPriorReasons(current),
        },
        adoptionHistory: [],
      },
    } as const;
    profileStore.replace(withPrior);
    const result = await api.resolvePlan({
      machineBatchProfileId: current.id,
      greenLotId: "lot-kenya-kiambu-aa",
      cupGoal: "OMNI",
    });
    profileStore.replace({
      ...withPrior,
      batchPrior: {
        ...withPrior.batchPrior,
        materialization: {
          ...withPrior.batchPrior.materialization,
          model: { id: "m10-batch-prior-v2", version: "v2" },
        },
      },
    });
    expect(result.decision.batchPrior?.materialization.model.version).toBe("v1");
  });

  it("applies a positive history correction from two shortlisted lots", async () => {
    const selected = profileStore.byId("Kaleido M10:800")!;
    const target = db.greenLots.find((lot) => lot.id === "lot-kenya-kiambu-aa")!;
    const densityLot = db.greenLots.find((lot) => lot.id === "lot-ethiopia-guji-uraga")!;
    const moistureLot = db.greenLots.find((lot) => lot.id === "lot-colombia-el-paraiso")!;
    Object.assign(target, { densityGramsPerLitre: 845, moisturePct: 11.4 });
    Object.assign(densityLot, { densityGramsPerLitre: 842, moisturePct: 11.25 });
    Object.assign(moistureLot, { densityGramsPerLitre: 835, moisturePct: 11.35 });

    const sourceRoasts = [
      db.roasts.find((roast) => roast.batch === "01")!,
      db.roasts.find((roast) => roast.batch === "08")!,
    ];
    const historicalResolved = resolvePlan({
      machine: M10_CONFIG,
      profile: selected,
      chargeBias: "STANDARD",
      earlyEnergyBias: "STANDARD",
      cupGoal: CUP_GOAL_OFFSETS.OMNI,
      heuristic: GENERIC_V1,
    });
    for (const roast of sourceRoasts) {
      roast.machineBatchProfileId = selected.id;
      planningHistoryStore.replace({
        roastId: roast.id,
        corrections: [],
        acceptedChange: null,
        planSnapshot: {
          decision: {
            heuristicId: GENERIC_V1.id,
            heuristicVersion: GENERIC_V1.version,
            machineBatchProfileId: selected.id,
            profileRevision: selected.revision,
            cupGoal: "OMNI",
            finalChargeBias: "STANDARD",
            finalEarlyEnergyBias: "STANDARD",
          },
          resolvedPlan: historicalResolved,
        },
      });
    }

    const result = await api.resolvePlan({
      machineBatchProfileId: selected.id,
      greenLotId: target.id,
      cupGoal: "OMNI",
    });

    expect(result.basis.kind).toBe("GREEN_RULE_WITH_HISTORY");
    expect(result.historyCorrection?.corrected).toEqual(["charge", "earlyEnergy"]);
    expect(result.historyVotes.charge).toHaveLength(2);
    expect(result.historyVotes.earlyEnergy).toHaveLength(2);
    expect(result.decision).toMatchObject({
      initialChargeBias: "STRONGER",
      finalChargeBias: "STANDARD",
      initialEarlyEnergyBias: "STRONGER",
      finalEarlyEnergyBias: "STANDARD",
    });
    expect(result.resolvedPlan?.resolvedCharge.value).toBe(211);
  });

  it("preserves a legitimate needs-choice state instead of returning a fallback plan", async () => {
    const result = await api.resolvePlan({
      machineBatchProfileId: "Kaleido M10:600",
      greenLotId: "lot-kenya-kiambu-aa",
      cupGoal: "OMNI",
    });

    expect(result.status).toBe("NEEDS_USER_CHOICE");
    expect(result.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
    expect(result.resolvedPlan).toBeNull();
  });

  it("returns not-found for unknown authoritative identities", async () => {
    await expect(api.resolvePlan({
      machineBatchProfileId: "no-profile",
      greenLotId: "lot-kenya-kiambu-aa",
      cupGoal: "OMNI",
    })).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(api.resolvePlan({
      machineBatchProfileId: "Kaleido M10:800",
      greenLotId: "no-lot",
      cupGoal: "OMNI",
    })).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  });

  it("rejects a malformed request as a contract error", async () => {
    const response = await fetch("/api/plans/resolve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ machineBatchProfileId: "Kaleido M10:800" }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "INVALID_REQUEST" },
    });
  });

  it("rejects a successful response that fails the plan response contract", async () => {
    server.use(
      http.post("/api/plans/resolve", () => HttpResponse.json({ status: "RESOLVED" })),
    );

    await expect(api.resolvePlan({
      machineBatchProfileId: "Kaleido M10:800",
      greenLotId: "lot-kenya-kiambu-aa",
      cupGoal: "OMNI",
    })).rejects.toThrow(/did not match its contract/i);
  });
});
