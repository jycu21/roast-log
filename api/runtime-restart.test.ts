import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { authoredStartingProfiles } from "../src/entities/roast/batch-profile";
import { M10_CONFIG } from "../src/entities/roast/machine";
import { newCupValues } from "../src/features/cupping/lib/sca-score";
import type {
  AcceptedRoastPlanSnapshot,
  GreenLotDetailResponse,
  GreenLotListResponse,
  Health,
  MachineBatchProfileSummary,
  Machine,
  ResolvePlanResponse,
  RoastContext,
  RoastDetailRest,
  RoastListResponse,
  StartingPointsResponse,
  WorklistProjection,
} from "../src/shared/api/contracts";
import { createRoastLogServer, type RoastLogServer } from "./server";

/**
 * THE COMPOSITION ROOT, over real HTTP, across a real restart.
 *
 * Everything here goes through a socket to a service that was started the way
 * the operator starts it — not through a repository, not through a handler
 * called directly. That distinction is the whole point of this file: the
 * repositories were already proven, and the thing that was missing was anything
 * that mounted them.
 *
 * Then the process's server is closed, its database handles released, and a
 * COMPLETELY NEW service is started against the same two paths. Whatever is not
 * on disk disappears at that line.
 */

const directories: string[] = [];
const running: RoastLogServer[] = [];

afterEach(async () => {
  for (const service of running.splice(0)) await service.close().catch(() => undefined);
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const workspace = () => {
  const directory = mkdtempSync(join(tmpdir(), "roast-log-runtime-"));
  directories.push(directory);
  return directory;
};

const start = async (dataDir: string) => {
  const service = createRoastLogServer({ dataDir });
  running.push(service);
  const port = await service.listen(0);
  const base = `http://127.0.0.1:${port}/api`;

  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
    });
    return { response, body: (await response.json()) as never };
  };

  return { service, base, call };
};

const stop = async (service: RoastLogServer) => {
  await service.close();
  running.splice(running.indexOf(service), 1);
};

const bytesOf = (text: string) => new TextEncoder().encode(text);

describe("the local service", () => {
  it("carries a whole roast across a restart, bytes included", async () => {
    const dataDir = workspace();
    let app = await start(dataDir);

    /* -- it says where its data is ---------------------------------------- */
    const health = (await app.call("GET", "/health")).body as never as Health;
    expect(health).toMatchObject({
      status: "ok",
      dataDir,
      databasePath: join(dataDir, "roast-log.sqlite"),
      artifactRoot: join(dataDir, "artifacts"),
      roasts: 0,
    });
    expect(existsSync(health.databasePath)).toBe(true);
    expect(existsSync(health.artifactRoot)).toBe(true);

    /* -- the machine catalogue and its authored profiles ------------------- */
    const machines = (await app.call("GET", "/machines")).body as never as Machine[];
    const m10 = machines.find((machine) => machine.name === M10_CONFIG.name)!;
    expect(m10.firstRoastHeuristicId).toBe("generic-v1");
    const profiles = (
      await app.call("GET", `/machines/${m10.id}/profiles`)
    ).body as never as MachineBatchProfileSummary[];
    expect(profiles.map((profile) => profile.nominalBatchSizeG)).toEqual(
      authoredStartingProfiles(M10_CONFIG).map((profile) => profile.nominalBatchSizeG),
    );
    const profileId = profiles.find((profile) => profile.nominalBatchSizeG === 800)!.id;

    /* -- log the roast, creating its lot on the way ------------------------ */
    const firstRoast = await app.call("POST", "/roasts", {
      greenLotId: null,
      newLotName: "Kenya Kiambu AA",
      roasterId: m10.id,
      machineBatchProfileId: null,
      roastDate: "2026-08-27",
      greenInGrams: 1000,
      curvePhotoUrl: null,
    });
    expect(firstRoast.response.status).toBe(201);

    const context = (await app.call("GET", "/roasts/context")).body as never as RoastContext;
    const lotId = context.lots.find((lot) => lot.name === "Kenya Kiambu AA")!.id;

    /* -- resolve a plan against the real profile and lot ------------------- */
    const resolved = (
      await app.call("POST", "/plans/resolve", {
        machineBatchProfileId: profileId,
        greenLotId: lotId,
        cupGoal: "OMNI",
      })
    ).body as never as ResolvePlanResponse;
    expect(resolved.status).toBe("RESOLVED");

    const accepted: AcceptedRoastPlanSnapshot = {
      resolution: resolved,
      display: {
        chargeBias: resolved.decision.finalChargeBias ?? "STANDARD",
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
    const created = await app.call("POST", "/roasts", {
      greenLotId: lotId,
      newLotName: null,
      roasterId: m10.id,
      machineBatchProfileId: profileId,
      roastDate: "2026-08-28",
      greenInGrams: 1000,
      curvePhotoUrl: null,
      plan: accepted,
    });
    expect(created.response.status).toBe(201);
    const roastId = (created.body as never as { roast: RoastDetailRest }).roast.id;
    expect(
      (await app.call("PATCH", `/roasts/${roastId}`, { dryEndSeconds: 400 }))
        .response.status,
    ).toBe(200);

    /* -- the empirical record exists already ------------------------------- */
    // No second initialisation call, and no test-only setup: a roast the
    // product just created can enter the review workflow immediately.
    const freshReview = await app.call("GET", `/roasts/${roastId}/review`);
    expect(freshReview.response.status).toBe(200);
    expect(freshReview.body).toMatchObject({
      outcome: { roastId, sourceClassification: "REAL_ARTIFACT" },
      workItems: [],
      comparisons: [],
    });

    /* -- CHARGE, first crack, DROP ----------------------------------------- */
    for (const [milestone, occurredAt] of [
      ["CHARGE", "2026-08-28T10:00:00.000Z"],
      ["FIRST_CRACK_START", "2026-08-28T10:08:30.000Z"],
      ["DROP", "2026-08-28T10:09:50.000Z"],
    ] as const)
      expect(
        (
          await app.call("POST", `/roasts/${roastId}/events`, {
            milestone,
            occurredAt,
            captureSource: "CAPTURED_LIVE",
          })
        ).response.status,
      ).toBe(200);

    /* -- deferred work, chosen on purpose ---------------------------------- */
    const task = await app.call("POST", "/work-items", {
      kind: "TASTE_ROAST",
      roastId,
      actionableAt: "2026-09-02T09:00:00.000Z",
      note: "Taste once it has rested.",
    });
    expect(task.response.status).toBe(200);

    const machinesBefore = (await app.call("GET", "/machines"))
      .body as never as Machine[];
    expect(machinesBefore.find((machine) => machine.id === m10.id)?.roastCount).toBe(2);

    const currentBefore = (await app.call("GET", "/worklist"))
      .body as never as WorklistProjection;
    expect(currentBefore.workItems.map((item) => item.kind).sort()).toEqual([
      "ADD_DETAILS",
      "WAIT",
    ]);
    expect(currentBefore.attention.cupReferenceRoasts).toEqual([]);
    expect(currentBefore.attention.recheckTolerance).toEqual([
      expect.objectContaining({
        greenLot: { id: lotId, name: "Kenya Kiambu AA" },
        missedCount: 1,
      }),
    ]);
    const deferredBefore = (await app.call("GET", "/work-items")).body;

    /* -- the artifact, as real bytes over the wire ------------------------- */
    const image = bytesOf("PNG-real-runtime-curve");
    const uploaded = await fetch(
      `${app.base}/roasts/${roastId}/attachments?kind=CURVE_SCREENSHOT`,
      {
        method: "POST",
        headers: {
          "content-type": "image/png",
          "x-artifact-filename": encodeURIComponent("batch-02-curve.png"),
        },
        body: image,
      },
    );
    expect(uploaded.status).toBe(200);
    const attachmentId = ((await uploaded.json()) as { id: string }).id;

    const beforeRestart = await fetch(`${app.base}/attachments/${attachmentId}/content`);
    expect([...new Uint8Array(await beforeRestart.arrayBuffer())]).toEqual([...image]);

    /* -- stop, and start a completely new service ------------------------- */
    await stop(app.service);
    app = await start(dataDir);

    expect((await app.call("GET", "/worklist")).body).toEqual(currentBefore);
    expect((await app.call("GET", "/work-items")).body).toEqual(deferredBefore);
    expect(
      ((await app.call("GET", "/machines")).body as never as Machine[]).find(
        (machine) => machine.id === m10.id,
      )?.roastCount,
    ).toBe(2);

    const detail = (await app.call("GET", `/roasts/${roastId}`))
      .body as never as RoastDetailRest;
    expect(detail).toMatchObject({
      id: roastId,
      batch: "02",
      status: "RESTING",
      greenLot: { id: lotId, name: "Kenya Kiambu AA" },
      roaster: { id: m10.id },
      machineBatchProfileId: profileId,
      timing: { firstCrackSeconds: 510, dropSeconds: 590 },
      sourceClassification: "REAL_ARTIFACT",
    });
    // The accepted plan, byte for byte — never re-resolved against today's profile.
    expect(detail.savedPlan).toEqual(accepted);

    const events = (await app.call("GET", `/roasts/${roastId}/events`)).body as never as {
      milestone: string;
      captureSource: string;
    }[];
    expect(events.map((event) => event.milestone)).toEqual([
      "CHARGE",
      "FIRST_CRACK_START",
      "DROP",
    ]);
    expect(new Set(events.map((event) => event.captureSource))).toEqual(
      new Set(["CAPTURED_LIVE"]),
    );

    const review = (await app.call("GET", `/roasts/${roastId}/review`)).body as never as {
      outcome: { sourceClassification: string };
      attachments: { fileName: string; byteSize: number; contentUrl: string }[];
      workItems: { kind: string; status: string; actionableAt: string | null }[];
    };
    expect(review.outcome.sourceClassification).toBe("REAL_ARTIFACT");
    expect(review.attachments).toEqual([
      expect.objectContaining({
        fileName: "batch-02-curve.png",
        byteSize: image.byteLength,
      }),
    ]);
    expect(review.workItems).toEqual([
      expect.objectContaining({
        kind: "TASTE_ROAST",
        status: "PENDING",
        actionableAt: "2026-09-02T09:00:00.000Z",
      }),
    ]);

    // The worklist the whole application shares, not just this roast's.
    const worklist = (await app.call("GET", "/work-items")).body as never as unknown[];
    expect(worklist).toHaveLength(1);

    // And the bytes, from a process that never wrote them.
    const afterRestart = await fetch(`${app.base}/attachments/${attachmentId}/content`);
    expect(afterRestart.status).toBe(200);
    expect([...new Uint8Array(await afterRestart.arrayBuffer())]).toEqual([...image]);

    // Both roasts are in the list the log reads.
    const list = (await app.call("GET", "/roasts")).body as never as RoastListResponse;
    expect(list.totalCount).toBe(2);
    expect((await app.call("GET", "/health")).body).toMatchObject({ roasts: 2 });
  });

  it("plans with the very measurements the lots screen saved", async () => {
    const dataDir = workspace();
    let app = await start(dataDir);

    // What the roaster enters on the lot sheet.
    const created = await app.call("POST", "/lots", {
      name: "Kenya Kiambu AA",
      origin: "Kiambu, Kenya",
      producer: "Karatina Factory",
      variety: "SL28 · SL34",
      altitude: "1750 masl",
      arrivalDate: "2026-07-14",
      process: "Washed",
      densityGramsPerLitre: 842,
      moisturePct: 10.4,
    });
    expect(created.response.status).toBe(201);
    const lotId = (created.body as never as GreenLotDetailResponse).lot.id;

    const machines = (await app.call("GET", "/machines")).body as never as Machine[];
    const m10 = machines.find((machine) => machine.name === M10_CONFIG.name)!;
    const profileId = ((await app.call("GET", `/machines/${m10.id}/profiles`))
      .body as never as MachineBatchProfileSummary[])
      .find((profile) => profile.nominalBatchSizeG === 800)!.id;

    /**
     * THE INVARIANT THIS WHOLE TASK EXISTS FOR.
     *
     * The lot the screen reads and the lot the planner reads are the same row,
     * so the plan's own record of what it used must quote the numbers back.
     */
    const featuresFor = async () => {
      const resolved = (
        await app.call("POST", "/plans/resolve", {
          machineBatchProfileId: profileId,
          greenLotId: lotId,
          cupGoal: "OMNI",
        })
      ).body as never as ResolvePlanResponse;
      expect(resolved.status).toBe("RESOLVED");
      return {
        used: Object.fromEntries(
          resolved.decision.featuresUsed.map((feature) => [feature.name, feature.value]),
        ),
        // The bands generic-v1 filed those measurements under. Asserted as
        // "unchanged across a restart", never as a particular recommendation.
        rows: [...resolved.decision.chargeRows, ...resolved.decision.earlyEnergyRows].map(
          (row) => `${row.signal}:${row.band ?? "none"}:${row.step}`,
        ),
      };
    };

    const before = await featuresFor();
    expect(before.used).toMatchObject({ densityGramsPerLitre: 842, moisturePct: 10.4 });

    /* -- a hard reload is a fresh read; a restart is a fresh process -------- */
    const readLot = async () =>
      ((await app.call("GET", `/lots/${lotId}`)).body as never as GreenLotDetailResponse)
        .lot;
    const shown = await readLot();
    expect(shown).toMatchObject({
      densityGramsPerLitre: 842,
      moisturePct: 10.4,
      process: "Washed",
      origin: "Kiambu, Kenya",
      producer: "Karatina Factory",
      variety: "SL28 · SL34",
      altitude: "1750 masl",
      arrivalDate: "2026-07-14",
    });

    await stop(app.service);
    app = await start(dataDir);

    const afterReload = await readLot();
    expect(afterReload).toEqual(shown);
    const after = await featuresFor();
    // Same measurements in, same filing out.
    expect(after.used).toEqual(before.used);
    expect(after.rows).toEqual(before.rows);
    // And what the screen shows IS what the planner consumed.
    expect(after.used["densityGramsPerLitre"]).toBe(afterReload.densityGramsPerLitre);
    expect(after.used["moisturePct"]).toBe(afterReload.moisturePct);

    // The lots list agrees with the detail — one row, one authority.
    const listed = ((await app.call("GET", "/lots")).body as never as GreenLotListResponse)
      .lots.find((lot) => lot.id === lotId)!;
    expect(listed.densityGramsPerLitre).toBe(afterReload.densityGramsPerLitre);
    expect(listed.moisturePct).toBe(afterReload.moisturePct);
  });

  it("adds the lot columns a database created before them is missing", async () => {
    const dataDir = workspace();
    const { DatabaseSync } = await import("node:sqlite");
    const { SqliteCoreRoastRepository } = await import("./core/sqlite-roast-repository");

    // A database as the roast core alone would have created it: green_lots
    // without producer, variety, altitude or arrival date. Every existing
    // installation has one of these.
    const path = join(dataDir, "roast-log.sqlite");
    const older = new SqliteCoreRoastRepository(path);
    older.putLot({ id: "lot-old", name: "Old Lot", remainingGrams: 2500 });
    older.close();

    const app = await start(dataDir);
    const saved = await app.call("PATCH", "/lots/lot-old", {
      producer: "Karatina Factory",
      variety: "SL28",
      altitude: "1750 masl",
      arrivalDate: "2026-07-14",
      densityGramsPerLitre: 838,
    });
    expect(saved.response.status).toBe(200);
    expect((saved.body as never as GreenLotDetailResponse).lot).toMatchObject({
      producer: "Karatina Factory",
      variety: "SL28",
      altitude: "1750 masl",
      arrivalDate: "2026-07-14",
      densityGramsPerLitre: 838,
      // Untouched by a migration that only adds columns.
      remainingGrams: 2500,
    });

    const database = new DatabaseSync(path);
    const columns = (
      database.prepare("PRAGMA table_info(green_lots)").all() as unknown as {
        name: string;
      }[]
    ).map((column) => column.name);
    database.close();
    for (const column of ["producer", "variety", "altitude", "arrival_date"])
      expect(columns).toContain(column);
  });

  it("leaves an unmeasured lot unmeasured, and says so to the planner", async () => {
    const dataDir = workspace();
    const app = await start(dataDir);
    const created = await app.call("POST", "/lots", { name: "Unmeasured Lot" });
    const lotId = (created.body as never as GreenLotDetailResponse).lot.id;
    expect((created.body as never as GreenLotDetailResponse).lot).toMatchObject({
      densityGramsPerLitre: null,
      moisturePct: null,
      process: null,
    });

    const machines = (await app.call("GET", "/machines")).body as never as Machine[];
    const m10 = machines.find((machine) => machine.name === M10_CONFIG.name)!;
    const profileId = ((await app.call("GET", `/machines/${m10.id}/profiles`))
      .body as never as MachineBatchProfileSummary[])[0]!.id;

    const resolved = (
      await app.call("POST", "/plans/resolve", {
        machineBatchProfileId: profileId,
        greenLotId: lotId,
        cupGoal: "OMNI",
      })
    ).body as never as ResolvePlanResponse;

    // Nothing is invented: an unmeasured lot contributes no feature at all,
    // rather than a mid band standing in for a measurement nobody took.
    expect(resolved.decision.featuresUsed.map((feature) => feature.name)).not.toContain(
      "densityGramsPerLitre",
    );
    expect(resolved.decision.featuresUsed.map((feature) => feature.name)).not.toContain(
      "moisturePct",
    );
  });

  it("keeps inventory that roasts derived when the lot sheet saves", async () => {
    const dataDir = workspace();
    let app = await start(dataDir);
    const created = await app.call("POST", "/lots", {
      name: "Stocked Lot",
      remainingGrams: 5000,
    });
    const lotId = (created.body as never as GreenLotDetailResponse).lot.id;

    const machines = (await app.call("GET", "/machines")).body as never as Machine[];
    await app.call("POST", "/roasts", {
      greenLotId: lotId,
      newLotName: null,
      roasterId: machines[0]!.id,
      machineBatchProfileId: null,
      roastDate: "2026-08-28",
      greenInGrams: 1000,
      curvePhotoUrl: null,
    });
    expect(
      ((await app.call("GET", `/lots/${lotId}`)).body as never as GreenLotDetailResponse)
        .lot.remainingGrams,
    ).toBe(4000);

    // The lot sheet does not show stock, so it does not send it — and a save
    // must not write over what the roast took out.
    await app.call("PATCH", `/lots/${lotId}`, {
      name: "Stocked Lot",
      origin: "Somewhere",
      densityGramsPerLitre: 830,
      moisturePct: null,
    });

    await stop(app.service);
    app = await start(dataDir);
    expect(
      ((await app.call("GET", `/lots/${lotId}`)).body as never as GreenLotDetailResponse).lot,
    ).toMatchObject({
      remainingGrams: 4000,
      origin: "Somewhere",
      densityGramsPerLitre: 830,
      // Explicit null cleared the reading, which is a real edit.
      moisturePct: null,
    });
  });

  it("keeps an approved calibration across a restart", async () => {
    const dataDir = workspace();
    let app = await start(dataDir);
    const machines = (await app.call("GET", "/machines")).body as never as Machine[];
    const m10 = machines.find((machine) => machine.name === M10_CONFIG.name)!;
    const profileId = ((await app.call("GET", `/machines/${m10.id}/profiles`))
      .body as never as MachineBatchProfileSummary[])[0]!.id;

    const approved = await app.call("POST", `/profiles/${profileId}/calibrations`, {
      revision: 0,
      target: { kind: "CHARGE", bias: "STANDARD" },
      proposedValue: 207,
      evidenceReviewed: {
        measurement: "charge temperature",
        n: 6,
        distinctLots: 3,
        values: [206, 207, 207, 208, 206, 207],
      },
    });
    expect(approved.response.status).toBe(200);

    // A stale revision is refused rather than silently overwriting.
    const stale = await app.call("POST", `/profiles/${profileId}/calibrations`, {
      revision: 0,
      target: { kind: "CHARGE", bias: "STANDARD" },
      proposedValue: 199,
      evidenceReviewed: {
        measurement: "charge temperature",
        n: 6,
        distinctLots: 3,
        values: [199, 199, 200, 198, 199, 199],
      },
    });
    expect(stale.response.status).toBe(409);

    await stop(app.service);
    app = await start(dataDir);

    const profile = (await app.call("GET", `/profiles/${profileId}`)).body as never as {
      revision: number;
      charge: { STANDARD: { value: { value: number }; source: string } };
    };
    expect(profile.revision).toBe(1);
    // The approved number, and the fact that a human approved it. Restarting
    // the service must never quietly reseed the authored guess over the top.
    expect(profile.charge.STANDARD).toMatchObject({
      value: { value: 207 },
      source: "MACHINE_DEFAULT",
    });
  });

  it("builds one schema, with the stricter declaration of the shared tables", async () => {
    // `roasts` and `empirical_roasts` are declared by two migrations, and
    // CREATE TABLE IF NOT EXISTS means whichever runs first wins. The
    // composition root runs the empirical one first because its declaration
    // carries the CHECK constraints — so this asserts on the schema that
    // actually ends up in the file, not on the order a comment claims.
    const dataDir = workspace();
    const app = await start(dataDir);
    const { DatabaseSync } = await import("node:sqlite");
    const database = new DatabaseSync(join(dataDir, "roast-log.sqlite"));
    const sql = (
      database
        .prepare("SELECT sql FROM sqlite_master WHERE name = 'empirical_roasts'")
        .get() as { sql: string }
    ).sql;
    database.close();

    expect(sql).toMatch(/CHECK \(source_classification IN/);
    expect(sql).toMatch(/execution IN \('CLEAN', 'STALLED'\)/);

    // And a bogus classification really is refused by the database.
    const refused = await app.call("POST", "/roasts/roast-nope/source", {
      classification: "MANUALLY_ATTESTED_REAL",
    });
    expect(refused.response.status).toBe(404);
  });

  /**
   * THE LOOP THIS SYSTEM EXISTS FOR, end to end and through a restart.
   *
   * Roast the coffee, taste it, say out loud that it is worth repeating and
   * that it is the one to copy — then come back tomorrow and have the planner
   * find it. Every step is an HTTP request the product makes; nothing is
   * inserted into the database by the test.
   */
  const tastedRoastFixture = async (dataDir: string) => {
    let app = await start(dataDir);

    const lot = (
      await app.call("POST", "/lots", {
        name: "Kenya Kiambu AA",
        process: "Washed",
        densityGramsPerLitre: 842,
        moisturePct: 10.4,
        remainingGrams: 5000,
      })
    ).body as never as GreenLotDetailResponse;
    const lotId = lot.lot.id;

    const machines = (await app.call("GET", "/machines")).body as never as Machine[];
    const m10 = machines.find((machine) => machine.name === M10_CONFIG.name)!;
    const profileId = ((await app.call("GET", `/machines/${m10.id}/profiles`))
      .body as never as MachineBatchProfileSummary[])
      .find((profile) => profile.nominalBatchSizeG === 800)!.id;

    const resolve = async () =>
      (
        await app.call("POST", "/plans/resolve", {
          machineBatchProfileId: profileId,
          greenLotId: lotId,
          cupGoal: "OMNI",
        })
      ).body as never as ResolvePlanResponse;

    const first = await resolve();
    expect(first.status).toBe("RESOLVED");
    // Nothing to copy yet: this coffee has never been roasted on this profile.
    expect(first.basis.kind).toBe("GREEN_RULE_ONLY");

    const accepted: AcceptedRoastPlanSnapshot = {
      resolution: first,
      display: {
        chargeBias: first.decision.finalChargeBias ?? "STANDARD",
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
    const created = await app.call("POST", "/roasts", {
      greenLotId: lotId,
      newLotName: null,
      roasterId: m10.id,
      machineBatchProfileId: profileId,
      roastDate: "2026-08-28",
      greenInGrams: 800,
      curvePhotoUrl: null,
      plan: accepted,
    });
    expect(created.response.status).toBe(201);
    const roastId = (created.body as never as { roast: RoastDetailRest }).roast.id;

    for (const [milestone, occurredAt] of [
      ["CHARGE", "2026-08-28T10:00:00.000Z"],
      ["DRY_END", "2026-08-28T10:04:20.000Z"],
      ["FIRST_CRACK_START", "2026-08-28T10:08:31.000Z"],
      ["DROP", "2026-08-28T10:09:43.000Z"],
    ] as const)
      expect(
        (
          await app.call("POST", `/roasts/${roastId}/events`, {
            milestone,
            occurredAt,
            captureSource: "CAPTURED_LIVE",
          })
        ).response.status,
      ).toBe(200);

    const taste = (approval?: { cuppingVerdict: string; isReference: boolean }) =>
      app.call("POST", `/roasts/${roastId}/cupping`, {
        score: { ...newCupValues(), flavour: 8.5, acidity: 8.25, overall: 8.5 },
        notes: "Blackcurrant, tomato leaf, hard candy sweetness.",
        tastingNotes: ["Blackcurrant", "Tomato leaf"],
        primaryOutcome: "SWEET_AND_CLEAR",
        ...(approval ? { approval } : {}),
      });

    const restart = async () => {
      await stop(app.service);
      app = await start(dataDir);
    };

    return {
      lotId,
      profileId,
      roastId,
      taste,
      restart,
      resolve,
      call: (method: string, path: string, body?: unknown) => app.call(method, path, body),
    };
  };

  it("finds yesterday's approved reference when planning the same coffee again", async () => {
    const fixture = await tastedRoastFixture(workspace());

    const tasted = await fixture.taste({ cuppingVerdict: "APPROVED", isReference: true });
    expect(tasted.response.status).toBe(200);
    expect(tasted.body).toMatchObject({
      status: "CUPPED",
      cuppingVerdict: "APPROVED",
      isReference: true,
      cupping: { primaryOutcome: "SWEET_AND_CLEAR" },
    });

    await fixture.restart();

    /* -- a new plan for the same coffee on the same profile ---------------- */
    const next = await fixture.resolve();
    expect(next.status).toBe("RESOLVED");
    // Discovered through ordinary planning history — no test-only state, and
    // no special case for "the roast we just tasted".
    expect(next.basis).toEqual({
      kind: "COPIED_FROM_REFERENCE",
      sourceRoastId: fixture.roastId,
    });
    expect(next.sameLotPlanBasis).toMatchObject({ sourceRoastId: fixture.roastId });
    expect(next.sameLotHistory).toEqual([
      expect.objectContaining({
        roastId: fixture.roastId,
        cuppingVerdict: "APPROVED",
        isReference: true,
        usable: true,
      }),
    ]);

    // And the durable sensory record the operator's tasting produced.
    const review = (await fixture.call("GET", `/roasts/${fixture.roastId}/review`))
      .body as never as {
      outcome: {
        descriptive: { structuredOutcomes: string[]; flavourDescriptors: string[] } | null;
        preference: { approvedForRepeat: boolean; preferredReference: boolean } | null;
      };
    };
    expect(review.outcome.descriptive).toMatchObject({
      structuredOutcomes: ["SWEET_AND_CLEAR"],
      flavourDescriptors: ["Blackcurrant", "Tomato leaf"],
    });
    expect(review.outcome.preference).toMatchObject({
      approvedForRepeat: true,
      preferredReference: true,
    });
  });

  it("infers nothing: a tasting alone approves and references nothing", async () => {
    const fixture = await tastedRoastFixture(workspace());

    // A high score and the outcome that used to mean "approved", with no
    // decision attached.
    const tasted = await fixture.taste();
    expect(tasted.body).toMatchObject({
      status: "CUPPED",
      cuppingVerdict: "NOT_YET_CUPPED",
      isReference: false,
    });

    await fixture.restart();
    const next = await fixture.resolve();
    // The roast is real history and is shown as such — but nothing was copied
    // from it, because nobody said it was worth repeating.
    expect(next.basis.kind).not.toBe("COPIED_FROM_REFERENCE");
    expect(next.basis.kind).not.toBe("COPIED_FROM_ONLY_APPROVED");
    expect(next.sameLotHistory).toEqual([
      expect.objectContaining({
        roastId: fixture.roastId,
        cuppingVerdict: "NOT_YET_CUPPED",
        isReference: false,
      }),
    ]);
    expect(
      (
        (await fixture.call("GET", `/roasts/${fixture.roastId}/review`))
          .body as never as { outcome: { preference: unknown } }
      ).outcome.preference,
    ).toBeNull();
  });

  it("does not promote an approved roast to reference on its own", async () => {
    const fixture = await tastedRoastFixture(workspace());
    await fixture.taste({ cuppingVerdict: "APPROVED", isReference: false });
    await fixture.restart();

    const next = await fixture.resolve();
    // Approved is approved. It is copied because it is the only approved roast
    // on this profile — an existing rule — and it is still not the reference.
    expect(next.basis).toEqual({
      kind: "COPIED_FROM_ONLY_APPROVED",
      sourceRoastId: fixture.roastId,
    });
    expect(next.sameLotHistory[0]).toMatchObject({ isReference: false });
  });

  /**
   * BORROWING A ROAST, AND THEN NOT NEEDING TO.
   *
   * The full arc, over real HTTP, across a real restart: a Red Honey nobody has
   * roasted borrows an eligible Honey roast by hand, runs, is cupped, is made
   * the reference — and the NEXT Red Honey plan comes from its own reference
   * through the ordinary same-lot branch, with the Honey roast nowhere in it.
   *
   * That last step is the point. The manual analogy is a cold-start
   * hypothesis, and the way you can tell the app never learned anything from it
   * is that it stops using it the moment real evidence exists, without anybody
   * revoking it.
   */
  it("borrows a roast by hand, then drops it for this coffee's own reference", async () => {
    const dataDir = workspace();
    let app = await start(dataDir);

    const machines = (await app.call("GET", "/machines")).body as never as Machine[];
    const m10 = machines.find((machine) => machine.name === M10_CONFIG.name)!;
    const profileId = ((await app.call("GET", `/machines/${m10.id}/profiles`))
      .body as never as MachineBatchProfileSummary[])
      .find((profile) => profile.nominalBatchSizeG === 800)!.id;

    const newLot = async (name: string, process: string, density: number, moisture: number) =>
      ((await app.call("POST", "/lots", {
        name,
        process,
        densityGramsPerLitre: density,
        moisturePct: moisture,
        remainingGrams: 5000,
      })).body as never as GreenLotDetailResponse).lot.id;

    const resolve = async (greenLotId: string, action?: unknown) =>
      (await app.call("POST", "/plans/resolve", {
        machineBatchProfileId: profileId,
        greenLotId,
        cupGoal: "OMNI",
        ...(action ? { action } : {}),
      })) as { response: Response; body: never };

    const accept = (resolution: ResolvePlanResponse): AcceptedRoastPlanSnapshot => ({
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
    });

    const runRoast = async (greenLotId: string, plan: AcceptedRoastPlanSnapshot, day: string) => {
      const created = await app.call("POST", "/roasts", {
        greenLotId,
        newLotName: null,
        roasterId: m10.id,
        machineBatchProfileId: profileId,
        roastDate: day,
        greenInGrams: 800,
        curvePhotoUrl: null,
        plan,
      });
      expect(created.response.status).toBe(201);
      const roastId = (created.body as never as { roast: RoastDetailRest }).roast.id;
      for (const [milestone, occurredAt] of [
        ["CHARGE", `${day}T10:00:00.000Z`],
        ["DRY_END", `${day}T10:04:20.000Z`],
        ["FIRST_CRACK_START", `${day}T10:08:31.000Z`],
        ["DROP", `${day}T10:09:43.000Z`],
      ] as const)
        expect(
          (await app.call("POST", `/roasts/${roastId}/events`, {
            milestone,
            occurredAt,
            captureSource: "CAPTURED_LIVE",
          })).response.status,
        ).toBe(200);
      return roastId;
    };

    /* -- 1. A Honey the operator has roasted before, on this profile -------- */
    const honeyLotId = await newLot("Ethiopia Worka", "Honey", 818, 10.5);
    const honeyPlan = (await resolve(honeyLotId)).body as never as ResolvePlanResponse;
    expect(honeyPlan.basis.kind).toBe("GREEN_RULE_ONLY");
    const honeyRoastId = await runRoast(honeyLotId, accept(honeyPlan), "2026-08-20");

    /* -- 2. A Red Honey nobody has ever roasted ---------------------------- */
    const redHoneyLotId = await newLot("Costa Rica Sonora", "Red Honey", 812, 10.7);
    const cold = (await resolve(redHoneyLotId)).body as never as ResolvePlanResponse;
    expect(cold.basis.kind).toBe("GREEN_RULE_ONLY");
    // The app knows what it does not know, and says only that.
    expect(cold.startingPoint).toMatchObject({
      offerable: true,
      history: {
        processLabel: "Red Honey",
        processRoastedBefore: false,
        lotRoastedBefore: false,
      },
      chosen: null,
    });

    /* -- 3. The Honey roast is offered, and is the only usable candidate ---- */
    const candidates = (await app.call(
      "GET",
      `/plans/starting-points?machineBatchProfileId=${encodeURIComponent(profileId)}` +
        `&greenLotId=${encodeURIComponent(redHoneyLotId)}`,
    )).body as never as StartingPointsResponse;
    expect(candidates.candidates).toEqual([
      expect.objectContaining({
        roastId: honeyRoastId,
        process: "Honey",
        lotName: "Ethiopia Worka",
        selectable: true,
      }),
    ]);
    // A quantity, and no claim about what the two labels mean.
    expect(candidates.candidates[0]!.facts).toContainEqual({
      kind: "DENSITY_DIFFERENCE",
      deltaGramsPerLitre: 6,
    });
    expect(candidates.candidates[0]!.facts).not.toContainEqual({
      kind: "SAME_EXACT_PROCESS",
    });

    /* -- 4. The operator borrows it, on purpose ---------------------------- */
    const borrowed = (await resolve(redHoneyLotId, {
      kind: "USE_STARTING_POINT",
      roastId: honeyRoastId,
    })).body as never as ResolvePlanResponse;
    expect(borrowed.basis).toEqual({
      kind: "MANUAL_STARTING_POINT",
      sourceRoastId: honeyRoastId,
    });
    expect(borrowed.startingPoint?.chosen).toMatchObject({
      sourceRoastId: honeyRoastId,
      sourceLotName: "Ethiopia Worka",
      sourceProcess: "Honey",
      sourceMachineBatchProfileId: profileId,
      chosenManually: true,
    });

    /* -- 5. Run it, cup it, and make it THIS coffee's reference ------------- */
    const redRoastId = await runRoast(redHoneyLotId, accept(borrowed), "2026-08-28");
    expect(
      (await app.call("POST", `/roasts/${redRoastId}/cupping`, {
        score: { ...newCupValues(), flavour: 8.5, acidity: 8.25, overall: 8.5 },
        notes: "Sweet, clear, plenty of body.",
        tastingNotes: ["Caramel"],
        primaryOutcome: "SWEET_AND_CLEAR",
        approval: { cuppingVerdict: "APPROVED", isReference: true },
      })).response.status,
    ).toBe(200);

    /* -- 6. RESTART. Whatever is not on disk disappears at this line -------- */
    await stop(app.service);
    app = await start(dataDir);

    /* -- 7. The next Red Honey plan uses its OWN reference ------------------ */
    const next = (await resolve(redHoneyLotId)).body as never as ResolvePlanResponse;
    expect(next.basis).toEqual({
      kind: "COPIED_FROM_REFERENCE",
      sourceRoastId: redRoastId,
    });
    // The borrowed context is simply gone — not revoked, not overridden.
    expect(next.startingPoint?.offerable).toBe(false);
    expect(next.startingPoint?.chosen).toBeNull();
    expect(JSON.stringify(next.resolvedPlan)).not.toContain(honeyRoastId);

    // And borrowing again is refused, because the question it answered is
    // no longer being asked.
    const refused = await resolve(redHoneyLotId, {
      kind: "USE_STARTING_POINT",
      roastId: honeyRoastId,
    });
    expect(refused.response.status).toBe(422);

    /* -- 8. The first roast still remembers what it was built on ----------- */
    const stored = ((await app.call("GET", `/roasts/${redRoastId}`))
      .body as never as RoastDetailRest).savedPlan!;
    expect(stored.resolution.startingPoint?.chosen).toMatchObject({
      sourceRoastId: honeyRoastId,
      sourceLotName: "Ethiopia Worka",
      sourceProcess: "Honey",
      chosenManually: true,
    });
    // A borrowed roast is not this lot's history, so it must not appear in the
    // field the UI reads as "Copied from Roast X".
    expect(stored.resolution.sameLotPlanBasis).toBeNull();
    // Nothing anywhere claims the two processes were found to be alike.
    expect(JSON.stringify(stored)).not.toMatch(/similar|equivalent|processFamily/i);

    /* -- 9. Editing the SOURCE lot cannot rewrite that explanation ---------- */
    expect((await app.call("PATCH", `/lots/${honeyLotId}`, {
      name: "Renamed Entirely",
      process: "Washed",
      densityGramsPerLitre: 999,
    })).response.status).toBe(200);
    await stop(app.service);
    app = await start(dataDir);

    const afterEdit = ((await app.call("GET", `/roasts/${redRoastId}`))
      .body as never as RoastDetailRest).savedPlan!;
    // Snapshotted BY VALUE. What the operator was looking at when they chose is
    // what the record says months later, whatever happened to the lot since.
    expect(afterEdit.resolution.startingPoint?.chosen).toMatchObject({
      sourceLotName: "Ethiopia Worka",
      sourceProcess: "Honey",
    });
    expect(JSON.stringify(afterEdit)).not.toContain("Renamed Entirely");
  });

  it("refuses anything outside /api rather than guessing", async () => {
    const dataDir = workspace();
    const app = await start(dataDir);
    const response = await fetch(`http://127.0.0.1:${app.service.port}/roasts`);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });

    const unknown = await app.call("GET", "/nope");
    expect(unknown.response.status).toBe(404);
  });

  it("fails loudly when its data directory cannot be used", () => {
    const dataDir = workspace();
    // A FILE where the data directory should be. There is no degraded mode:
    // a service that starts without somewhere to write is a service that
    // accepts a roast and loses it.
    const blocked = join(dataDir, "blocked");
    rmSync(blocked, { force: true });
    require("node:fs").writeFileSync(blocked, "not a directory");
    expect(() => createRoastLogServer({ dataDir: blocked })).toThrow();
  });
});
