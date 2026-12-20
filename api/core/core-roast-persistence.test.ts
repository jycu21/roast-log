import { referencePlan } from "../../src/test/reference-plan";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { authoredStartingProfiles } from "../../src/entities/roast/batch-profile";
import { M10_CONFIG } from "../../src/entities/roast/machine";
import {
  createRoastEventService,
  migrateLegacyRoastTiming,
} from "../../src/entities/roast/roast-event";
import {
  resolvePlanOperation,
  type PlanningRepository,
} from "../../src/features/roasts/lib/resolve-plan-operation";
import {
  type AcceptedRoastPlanSnapshot,
  type CreateRoastRequest,
} from "../../src/shared/api/contracts";
import { SqliteRoastEventRepository } from "../roast-events/sqlite-repository";
import { SqliteCoreRoastRepository } from "./sqlite-roast-repository";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const lot = {
  id: "lot-history",
  name: "History Lot",
  process: "Washed",
  densityGramsPerLitre: 705,
  moisturePct: 10.7,
};

const profile = authoredStartingProfiles(M10_CONFIG)[0]!;
const machine = { ...M10_CONFIG, id: "machine-m10", active: true };

const planningRepository = (roasts: PlanningRepository["roasts"]): PlanningRepository => ({
  profileById: (id) => id === profile.id ? profile : null,
  machineForProfile: (candidate) => candidate.id === profile.id ? machine : null,
  lotById: (id) => id === lot.id ? lot : null,
  lots: () => [lot],
  roasts,
});

const acceptedPlan = (): AcceptedRoastPlanSnapshot => {
  const resolution = referencePlan(lot.id, profile.id, profile.nominalBatchSizeG);
  if (resolution.status !== "RESOLVED") throw new Error("Fixture did not resolve.");
  return {
    resolution,
    display: {
      chargeBias: resolution.decision.finalChargeBias ?? "STANDARD",
      cupGoal: "OMNI",
      chargeTempC: { low: "198", high: "202" },
      drying: { low: "255", high: "275" },
      maillard: { low: "190", high: "215" },
      development: { low: "65", high: "80" },
      deltaBtC: { low: "7", high: "10" },
      referenceRoastId: null,
    },
    acceptedAt: "2026-08-28T09:55:00.000Z",
  };
};

const createInput = (plan: AcceptedRoastPlanSnapshot = acceptedPlan()): CreateRoastRequest => ({
  greenLotId: lot.id,
  newLotName: null,
  roasterId: machine.id,
  machineBatchProfileId: profile.id,
  roastDate: "2026-08-28",
  greenInGrams: 1000,
  curvePhotoUrl: null,
  plan,
});

describe("durable core roasts", () => {
  it("makes a product-created roast visible to normal same-lot planning after restart", async () => {
    const directory = mkdtempSync(join(tmpdir(), "core-roast-history-"));
    directories.push(directory);
    const path = join(directory, "roast-log.sqlite");
    let core = new SqliteCoreRoastRepository(path);
    core.putLot({ ...lot, remainingGrams: 5000 });
    core.putMachine(machine);
    const created = core.create(createInput());
    const roastId = created.roast.id;
    const events = new SqliteRoastEventRepository(path);
    const service = createRoastEventService(events);
    service.record(roastId, {
      milestone: "CHARGE", occurredAt: "2026-08-28T10:00:00.000Z",
      captureSource: "CAPTURED_LIVE", observations: [], abortReason: null, note: null,
    });
    service.record(roastId, {
      milestone: "DROP", occurredAt: "2026-08-28T10:09:50.000Z",
      captureSource: "CAPTURED_LIVE", observations: [], abortReason: null, note: null,
    });
    core.setApprovalReference(roastId, "APPROVED", true);
    events.close();
    core.close();

    core = new SqliteCoreRoastRepository(path);
    const result = resolvePlanOperation({
      request: {
        machineBatchProfileId: profile.id,
        greenLotId: lot.id,
        cupGoal: "OMNI",
        action: { kind: "BUILD_ON_ROAST", roastId },
      },
      repository: planningRepository(() => core.planningRoasts()),
    });
    expect(result.sameLotHistory).toEqual(expect.arrayContaining([
      expect.objectContaining({ roastId, usable: true }),
    ]));
    expect(result.sameLotPlanBasis?.sourceRoastId).toBe(roastId);
    core.close();
  });

  it("rolls back every create failpoint and preserves omitted versus null PATCH", () => {
    const directory = mkdtempSync(join(tmpdir(), "core-roast-atomic-"));
    directories.push(directory);
    const core = new SqliteCoreRoastRepository(join(directory, "roast-log.sqlite"));
    core.putLot({ ...lot, remainingGrams: 5000 });
    core.putMachine(machine);
    for (const failpoint of ["AFTER_ROAST", "AFTER_PLAN", "AFTER_SIDE_EFFECT"] as const) {
      expect(() => core.create(createInput(), failpoint)).toThrow("Injected create failure");
      expect(core.countRoasts()).toBe(0);
      expect(core.context().lots[0]?.remainingGrams).toBe(5000);
    }

    const roast = core.create(createInput()).roast;
    expect(core.patch(roast.id, { notes: "keep me" }).notes).toBe("keep me");
    expect(core.patch(roast.id, {}).notes).toBe("keep me");
    expect(core.patch(roast.id, { notes: null }).notes).toBeNull();
    expect(() => core.patch(roast.id, {
      firstCrackSeconds: 1,
    } as never)).toThrow();
    core.close();
  });

  it("patches status and notes without rewriting historical event timing", () => {
    const directory = mkdtempSync(join(tmpdir(), "core-roast-legacy-status-"));
    directories.push(directory);
    const path = join(directory, "roast-log.sqlite");
    const core = new SqliteCoreRoastRepository(path);
    core.putLot({ ...lot, remainingGrams: 5000 });
    core.putMachine(machine);
    const roastId = core.create(createInput()).roast.id;
    core.patch(roastId, { status: "RESTING" });

    const eventRepository = new SqliteRoastEventRepository(path);
    migrateLegacyRoastTiming(
      eventRepository,
      roastId,
      { firstCrackSeconds: 510, dropSeconds: 590 },
      "2026-08-01T10:10:00.000Z",
    );
    const eventService = createRoastEventService(eventRepository);
    const before = eventService.list(roastId);
    expect(before).toEqual([
      expect.objectContaining({
        milestone: "FIRST_CRACK_START",
        atSeconds: 510,
        occurredAt: null,
        captureSource: "LEGACY_UNVERIFIED",
      }),
      expect.objectContaining({
        milestone: "DROP",
        atSeconds: 590,
        occurredAt: null,
        captureSource: "LEGACY_UNVERIFIED",
      }),
    ]);

    expect(core.patch(roastId, { status: "READY" }).status).toBe("READY");
    expect(eventService.list(roastId)).toEqual(before);
    expect(eventService.list(roastId).some((event) => event.milestone === "CHARGE"))
      .toBe(false);

    expect(core.patch(roastId, {
      status: "RESTING",
      notes: "Status and notes only.",
    })).toMatchObject({ status: "RESTING", notes: "Status and notes only." });
    expect(eventService.list(roastId)).toEqual(before);

    eventRepository.close();
    core.close();
  });
});
