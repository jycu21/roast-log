import { referencePlan } from "../../src/test/reference-plan";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import worker from "../index";
import { createWorkerRoastLogApp, type WorkerRoastLogApp } from "../app";
import { ConcurrentWriteConflict } from "../../api/awaitable";
import { storeAttachment } from "../../api/empirical/attachment-upload";
import type { ArtifactStore } from "../../api/empirical/artifact-store-boundary";
import type { PersistedRoastEmpiricalOutcome } from "../../src/entities/roast/empirical-outcome";
import { emptyTechnicalAssessment } from "../../src/entities/roast/technical-assessment";
import { D1EmpiricalRepository, createD1EmpiricalService } from "../d1-empirical-repository";
import { D1RoastEventRepository } from "../d1-roast-event-repository";
import { R2ArtifactStore } from "../r2-artifact-store";
import type {
  Roaster,
  AcceptedRoastPlanSnapshot,
  Machine,
  MachineBatchProfileSummary,
  ResolvePlanResponse,
  StartingPointsResponse,
  RoastDetailRest,
} from "../../src/shared/api/contracts";

const call = async (method: string, path: string, body?: unknown) => {
  const response = await worker.fetch(new Request(`https://worker.test${path}`, {
    method,
    ...(body === undefined ? {} : {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  }), env);
  return { response, body: await response.clone().json() as unknown };
};

const callApp = async (
  app: WorkerRoastLogApp,
  method: string,
  path: string,
  body?: unknown,
) => {
  const response = await app.handle(new Request(`https://worker.test${path}`, {
    method,
    ...(body === undefined ? {} : {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  }));
  return { response, body: await response.clone().json() as unknown };
};

describe("Cloudflare runtime roasters", () => {
  it("seeds, edits and deletes through the shared D1 store", async () => {
    const listed = await call("GET", "/api/roasters");
    expect(listed.response.status).toBe(200);
    const m10 = (listed.body as Roaster[])
      .find((r) => r.name === "Kaleido M10")!;
    expect(m10.controls).toHaveLength(3);
    expect(m10.sizes.map((s) => s.grams)).toEqual([1000, 900, 800, 700, 600, 500]);

    const row = { id: "r", time: { kind: "FC", seconds: 40 }, stage: "Development", watchFor: "", settings: {} };
    const saved = await call("PUT", `/api/roasters/${m10.id}/sizes/1000`, { chargeC: 212, rows: [row] });
    expect(m10.sizes[0]!.slotId).toEqual(expect.any(String));
    expect(saved.body).toMatchObject({ sizes: expect.arrayContaining([
      { slotId: m10.sizes[0]!.slotId, revision: 1, grams: 1000, chargeC: 212, rows: [row] },
    ]) });

    const created = await call("POST", "/api/roasters", { name: "Test roaster" });
    const id = (created.body as { id: string }).id;
    await call("PUT", `/api/roasters/${id}/controls`, {
      controls: [{ id: null, name: "Heat", unit: "%", min: 0, max: 100, step: 5 }],
    });
    await call("PUT", `/api/roasters/${id}/sizes/500`, { chargeC: null, rows: null });
    const deleted = await call("DELETE", `/api/machines/${id}`);
    expect(deleted.body).toEqual({ deletedMachineId: id });
    expect((await call("GET", `/api/roasters/${id}`)).response.status).toBe(404);
  });
});

describe("Cloudflare runtime green lots", () => {
  it("creates, reads and edits a lot through the shared D1 store", async () => {
    const lot = {
      name: "Rwanda Inzovu Peaberry", origin: "Rwanda", region: null, variety: null,
      altitudeMinM: 1700, altitudeMaxM: 1900, supplier: null, cropYear: "2025/26", receivedDate: "2026-12-02",
      process: "Washed", receivedGrams: 10000, densityGramsPerLitre: null, moisturePct: null,
    };
    const created = await call("POST", "/api/green-lots", lot);
    expect(created.response.status).toBe(201);
    const id = (created.body as { id: string }).id;
    expect(created.body).toMatchObject({ ...lot, stockGrams: 10000 });
    const saved = await call("PUT", `/api/green-lots/${id}`, { ...lot, receivedGrams: null });
    expect(saved.body).toMatchObject({ receivedGrams: null, stockGrams: null });
    const listed = await call("GET", "/api/green-lots");
    expect((listed.body as { lots: { id: string }[] }).lots.map((l) => l.id)).toContain(id);
  });
});

describe("Cloudflare runtime roast book", () => {
  it("records a planned roast, locks the plan and scores a cupping on D1", async () => {
    const lot = (await call("POST", "/api/green-lots", {
      name: "D1 book lot", origin: null, region: null, variety: null, altitudeMinM: null,
      altitudeMaxM: null, supplier: null, cropYear: null, receivedDate: null, process: null, receivedGrams: 5000,
      densityGramsPerLitre: null, moisturePct: null,
    })).body as { id: string };
    const roaster = ((await call("GET", "/api/roasters")).body as { id: string }[])[0]!;
    const sheet = [{ id: "a", time: { kind: "CLOCK", seconds: 0 }, stage: "Charge", watchFor: "", settings: {} }];
    const plan = (await call("POST", "/api/plans", {
      lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: null, sourceKind: "BLANK", sourceRoastId: null,
      sourceRows: [], chargeC: 214, rows: sheet,
    })).body as { id: string };
    const machine = ((await call("GET", "/api/roasters")).body as Roaster[]).find(m => m.name === "Kaleido M10")!;
    const slot = machine.sizes.find(s => s.grams === 500)!;
    const manual = await call("POST", "/api/plans", {
      lotId: lot.id, roasterId: machine.id, grams: 500, plannedFor: null, sourceKind: "BLANK", sourceRoastId: null,
      sourceRows: [], chargeC: 201, rows: [
        { ...sheet[0], time: { kind: "BT", c: 145, probe: "BT" }, stage: "", settings: Object.fromEntries(machine.controls.map(c => [c.id, 60])) },
        { ...sheet[0], id: "drop", time: { kind: "BT", c: 208, probe: "BT" }, stage: "Drop" },
      ],
      sheet: { version: 2, configRevision: machine.configRevision, slotId: slot.slotId, experimental: true, notes: "D1 notes",
        objective: null, maxDropC: 208 },
    });
    expect(manual.body).toMatchObject({ sheet: { slotId: slot.slotId, nominalGrams: 500, notes: "D1 notes" } });
    const creation = {
      requestId: "d1-retry", planRevision: 0, planId: plan.id, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00+08:00",
    };
    const drafted = await call("POST", "/api/roast-records", creation);
    expect((await call("POST", "/api/roast-records", creation)).body).toEqual(drafted.body);
    expect(drafted.body).toMatchObject({ rows: [], chargeC: null, evidence: { mode: "UNKNOWN" } });
    expect(drafted.response.status).toBe(201);
    const roast = drafted.body as { id: string };
    expect(drafted.body).toMatchObject({ draft: true, roastedAt: "2026-12-12T10:14:00+08:00", sourceKind: "PLAN" });
    expect((await call("PUT", `/api/roast-records/${roast.id}/roasted-weight`, { roastedGrams: 1000 })).response.status).toBe(409);
    expect((await call("PUT", `/api/roast-records/${roast.id}/roasted-weight`, { roastedGrams: 862 })).body).toMatchObject({ roastedGrams: 862 });
    const crossing = { crossing: "RISING", btC: 165, seconds: 270, state: "CONFIRMED", controlId: null, stepId: null, value: null };
    const session = { id: "trial", position: 2, gapSeconds: 480, previous: "R-001" };
    const recorded = await call("PUT", `/api/roast-records/${roast.id}`, {
      revision: ((await call("GET", `/api/roast-records/${roast.id}`)).body as { revision: number }).revision,
      review: { mode: "UNKNOWN", observations: [crossing], session, states: {} },
      roastedGrams: 862, dropTempC: 201, dryEndSeconds: 292, firstCrackSeconds: 514, dropSeconds: 596, chargeGrams: 1000, chargeC: 214,
      colour: { bean: 69, ground: null }, sourceKind: "PLAN", sourceRows: sheet, rows: [{ ...sheet[0], why: "" }], notes: "", finish: true,
    });
    expect(recorded.body).toMatchObject({ draft: false, realCompleted: true, evidence: { observations: [crossing], session }, firstCrackSeconds: 514, dropSeconds: 596, colour: { bean: 69, ground: null } });
    expect((await call("GET", `/api/plans/${plan.id}`)).body).toMatchObject({ roastId: roast.id });
    expect((await call("PUT", `/api/plans/${plan.id}`, { lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: null,
      sourceKind: "BLANK", sourceRoastId: null, sourceRows: [], chargeC: 200, rows: [] })).response.status).toBe(409);
    const cupped = await call("PUT", `/api/roast-records/${roast.id}/cupping`, {
      cuppedOn: "2026-12-17", cups: 1,
      attributes: { fragrance: 7, aroma: 7, flavour: 7, aftertaste: 7, acidity: 6, sweetness: 6, mouthfeel: 6, overall: 6 },
      nonUniform: 0, defective: 0, aroma: [], flavour: [], acidity: null, acidityWords: "", sweetness: null,
      sweetnessWords: "", mainTastes: [], mouthfeel: [], verdict: null, overallImpression: "", nextRoast: "",
    });
    expect(cupped.body).toMatchObject({ score: 87 });
    expect((await call("PUT", `/api/roast-records/${roast.id}/profile`, { name: "V4.3" })).body).toMatchObject({ savedAsProfile: true, profileName: "V4.3" });
    const next = await call("POST", "/api/plans", {
      lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: null, sourceKind: "ROAST", sourceRoastId: roast.id,
      sourceRows: sheet, chargeC: 214, rows: sheet,
    });
    expect(next.response.status).toBe(201);
    expect(next.body).toMatchObject({ sourceKind: "ROAST", sourceRoastId: roast.id });
  });

  it("deletes a draft and its photo on D1, putting its weight back", async () => {
    const lot = (await call("POST", "/api/green-lots", {
      name: "D1 draft lot", origin: null, region: null, variety: null, altitudeMinM: null,
      altitudeMaxM: null, supplier: null, cropYear: null, receivedDate: null, process: null, receivedGrams: 5000,
      densityGramsPerLitre: null, moisturePct: null,
    })).body as { id: string };
    const roaster = ((await call("GET", "/api/roasters")).body as { id: string }[])[0]!;
    const draft = (await call("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00+08:00",
    })).body as { id: string };
    expect((await call("GET", `/api/green-lots/${lot.id}`)).body).toMatchObject({ stockGrams: 4000 });
    await env.DB.prepare(`INSERT INTO roast_attachments (id, roast_id, kind, file_name, media_type, byte_size, created_at,
      source_classification, storage_key) VALUES ('a-draft', ?, 'CURVE_SCREENSHOT', 'a.jpg', 'image/jpeg', 1, '2026-12-12', 'REAL_ARTIFACT', NULL)`)
      .bind(draft.id).run();
    const gone = await worker.fetch(new Request(`https://worker.test/api/roast-records/${draft.id}`, { method: "DELETE" }), env);
    expect(gone.status).toBe(204);
    expect((await call("GET", `/api/green-lots/${lot.id}`)).body).toMatchObject({ stockGrams: 5000 });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM roast_attachments WHERE id = 'a-draft'").first("n")).toBe(0);
  });
  it("records batches from the roaster's table on D1 and deletes the copied plan with its roast", async () => {
    const lot = (await call("POST", "/api/green-lots", {
      name: "D1 table lot", origin: null, region: null, variety: null, altitudeMinM: null,
      altitudeMaxM: null, supplier: null, cropYear: null, receivedDate: null, process: null, receivedGrams: 5000,
      densityGramsPerLitre: null, moisturePct: null,
    })).body as { id: string };
    const m = (await call("POST", "/api/roasters", { name: "D1 table roaster" })).body as Roaster;
    const machine = (await call("PUT", `/api/roasters/${m.id}/controls`, {
      controls: ["Heat", "Air", "Drum"].map(name => ({ id: null, name, unit: "%", min: 0, max: 100, step: 5 })),
      btProbe: "BT", verified: true, configRevision: m.configRevision,
    })).body as Roaster;
    const [heat, air, drum] = machine.controls.map(c => c.id);
    const rows = [
      { id: "charge", time: { kind: "CHARGE" }, stage: "Charge", watchFor: "", settings: { [heat!]: 75, [air!]: 30, [drum!]: 70 } },
      { id: "drop", time: { kind: "BT", probe: "BT", c: 207 }, stage: "Drop", watchFor: "", milestone: "DROP", settings: {} },
    ];
    const slot = ((await call("PUT", `/api/roasters/${m.id}/sizes/833`, { chargeC: 202, rows })).body as Roaster).sizes.find(s => s.grams === 833)!;
    const record = (requestId: string, tableRevision = slot.revision!) => call("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: m.id, chargeGrams: 833, roastDate: "2026-12-16", roastedAt: "2026-12-16T10:14:00+08:00",
      requestId, followed: "TABLE", table: { slotId: slot.slotId, tableRevision, configRevision: machine.configRevision },
    });
    const first = (await record("t1")).body as { id: string; planId: string; evidence: { mode: string } };
    expect(first.evidence.mode).toBe("FOLLOWED");
    const second = await record("t2");
    expect(second.response.status).toBe(201);
    expect((await record("t3", slot.revision! + 1)).response.status).toBe(409);
    expect((await call("GET", `/api/green-lots/${lot.id}`)).body).toMatchObject({ stockGrams: 5000 - 2 * 833 });
    const gone = await worker.fetch(new Request(`https://worker.test/api/roast-records/${first.id}`, { method: "DELETE" }), env);
    expect(gone.status).toBe(204);
    expect((await call("GET", `/api/plans/${first.planId}`)).response.status).toBe(404);
    await worker.fetch(new Request(`https://worker.test/api/roast-records/${(second.body as { id: string }).id}`, { method: "DELETE" }), env);
  });
});

describe("Cloudflare runtime roasting loop", () => {
  it("keeps editable machine identity and delete safety in the D1 REST path", async () => {
    let app = await createWorkerRoastLogApp(env);
    const original = ((await callApp(app, "GET", "/api/machines")).body as Machine[])
      .find((machine) => machine.name === "Kaleido M10")!;
    const profilesBefore = await env.DB.prepare(
      "SELECT id, machine_id, revision, profile_json FROM machine_batch_profiles WHERE machine_id = ? ORDER BY id",
    ).bind("Kaleido M10").all();
    const calibrationsBefore = await env.DB.prepare(
      `SELECT c.id, c.profile_id, c.from_revision, c.to_revision, c.record_json
         FROM profile_calibrations c
         JOIN machine_batch_profiles p ON p.id = c.profile_id
        WHERE p.machine_id = ? ORDER BY c.id`,
    ).bind("Kaleido M10").all();
    expect(profilesBefore.results.length).toBeGreaterThan(0);

    const renamed = await callApp(app, "PATCH", `/api/machines/${original.id}`, {
      name: "M10 · D1 restart proof",
      active: false,
    });
    expect(renamed.response.status).toBe(200);

    // A fresh composition root runs the authored seed again, like a Worker
    // restart. DO NOTHING must preserve the operator's display and status.
    app = await createWorkerRoastLogApp(env);
    const after = ((await callApp(app, "GET", "/api/machines")).body as Machine[])
      .find((machine) => machine.id === original.id)!;
    expect(after).toMatchObject({ name: "M10 · D1 restart proof", active: false });
    expect(after.controlChannels).toEqual(original.controlChannels);
    expect(after.sensors).toEqual(original.sensors);
    expect(after.heatingTraits).toEqual(original.heatingTraits);
    expect(after.firstRoastHeuristicId).toBe(original.firstRoastHeuristicId);
    expect((await env.DB.prepare("SELECT config_key FROM machines WHERE id = ?")
      .bind(original.id).first<{ config_key: string }>())?.config_key).toBe("Kaleido M10");
    expect((await callApp(app, "GET", `/api/machines/${original.id}/profiles`)).body)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: "Kaleido M10:800" })]));

    const refused = await callApp(app, "DELETE", `/api/machines/${original.id}`);
    expect(refused.response.status).toBe(422);
    expect(refused.body).toMatchObject({
      error: { code: "INVALID_ACTION", message: expect.stringMatching(/durable machine configuration/) },
    });
    expect((await env.DB.prepare(
      "SELECT id, machine_id, revision, profile_json FROM machine_batch_profiles WHERE machine_id = ? ORDER BY id",
    ).bind("Kaleido M10").all()).results).toEqual(profilesBefore.results);
    expect((await env.DB.prepare(
      `SELECT c.id, c.profile_id, c.from_revision, c.to_revision, c.record_json
         FROM profile_calibrations c
         JOIN machine_batch_profiles p ON p.id = c.profile_id
        WHERE p.machine_id = ? ORDER BY c.id`,
    ).bind("Kaleido M10").all()).results).toEqual(calibrationsBefore.results);

    const added = await callApp(app, "POST", "/api/machines", {
      name: "D1 custom loaner",
      typeText: "Temporary drum",
    });
    expect(added.response.status).toBe(201);
    const custom = added.body as Machine;
    expect(custom).toMatchObject({
      active: true,
      legacyTypeText: "Temporary drum",
      nominalCapacityMinG: 0,
      nominalCapacityMaxG: 0,
      firstRoastHeuristicId: null,
      heatingTraits: [],
      controlChannels: [],
      sensors: [],
    });
    expect((await callApp(app, "GET", `/api/machines/${custom.id}/profiles`)).body).toEqual([]);
    const nameOnly = await callApp(app, "PATCH", `/api/machines/${custom.id}`, {
      name: "D1 custom loaner renamed",
    });
    expect(nameOnly.body).toMatchObject({ legacyTypeText: "Temporary drum", active: true });
    const cleared = await callApp(app, "PATCH", `/api/machines/${custom.id}`, {
      typeText: null,
      active: false,
    });
    expect(cleared.body).toMatchObject({ legacyTypeText: null, active: false });
    expect((await callApp(app, "DELETE", `/api/machines/${custom.id}`)).response.status).toBe(200);

    // Leave the shared Miniflare database in its authored display state for the
    // rest of this file; the assertions above already exercised the restart.
    expect((await callApp(app, "PATCH", `/api/machines/${original.id}`, {
      name: original.name,
      active: original.active,
    })).response.status).toBe(200);
  });

  it("patches historical status and notes without touching legacy D1 events", async () => {
    const createdLot = await call("POST", "/api/lots", {
      name: "D1 Historical Status Lot",
      origin: "Malaysia",
      process: "Washed",
      remainingGrams: 2000,
      densityGramsPerLitre: null,
      moisturePct: null,
    });
    expect(createdLot.response.status).toBe(201);
    const lotId = (createdLot.body as { lot: { id: string } }).lot.id;
    const machines = (await call("GET", "/api/machines")).body as Machine[];
    const machine = machines.find((candidate) => candidate.name === "Kaleido M10")!;
    const created = await call("POST", "/api/roasts", {
      greenLotId: lotId,
      newLotName: null,
      roasterId: machine.id,
      machineBatchProfileId: null,
      roastDate: "2026-08-01",
      greenInGrams: 600,
      curvePhotoUrl: null,
    });
    expect(created.response.status).toBe(201);
    const roastId = (created.body as { roast: RoastDetailRest }).roast.id;
    expect((await call("PATCH", `/api/roasts/${roastId}`, {
      status: "RESTING",
    })).response.status).toBe(200);

    const legacy = (id: string, milestone: string, atSeconds: number) =>
      env.DB.prepare(`INSERT INTO roast_events (
        id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
        capture_source, initial_capture_source, corrected_at, retracted_at,
        observations_json, abort_reason, note
      ) VALUES (?, ?, ?, ?, NULL, ?, 'LEGACY_UNVERIFIED',
        'LEGACY_UNVERIFIED', NULL, NULL, '[]', NULL, NULL)`)
        .bind(id, roastId, milestone, atSeconds, "2026-08-01T10:10:00.000Z");
    await env.DB.batch([
      legacy("legacy-fc", "FIRST_CRACK_START", 510),
      legacy("legacy-drop", "DROP", 590),
    ]);
    const eventRows = () => env.DB.prepare(
      "SELECT * FROM roast_events WHERE roast_id = ? ORDER BY id",
    ).bind(roastId).all().then((result) => result.results);
    const before = await eventRows();
    expect(before).toEqual([
      expect.objectContaining({
        id: "legacy-drop",
        milestone: "DROP",
        at_seconds: 590,
        occurred_at: null,
        capture_source: "LEGACY_UNVERIFIED",
      }),
      expect.objectContaining({
        id: "legacy-fc",
        milestone: "FIRST_CRACK_START",
        at_seconds: 510,
        occurred_at: null,
        capture_source: "LEGACY_UNVERIFIED",
      }),
    ]);

    const ready = await call("PATCH", `/api/roasts/${roastId}`, { status: "READY" });
    expect(ready.response.status).toBe(200);
    expect(ready.body).toMatchObject({ status: "READY" });
    expect(await eventRows()).toEqual(before);

    const withNotes = await call("PATCH", `/api/roasts/${roastId}`, {
      status: "RESTING",
      notes: "Status and notes only.",
    });
    expect(withNotes.response.status).toBe(200);
    expect(withNotes.body).toMatchObject({
      status: "RESTING",
      notes: "Status and notes only.",
    });
    expect(await eventRows()).toEqual(before);
    expect((await call("GET", `/api/roasts/${roastId}/events`)).body).toEqual([
      expect.objectContaining({
        id: "legacy-fc",
        captureSource: "LEGACY_UNVERIFIED",
        occurredAt: null,
      }),
      expect.objectContaining({
        id: "legacy-drop",
        captureSource: "LEGACY_UNVERIFIED",
        occurredAt: null,
      }),
    ]);

    const replacement = await call("POST", `/api/roasts/${roastId}/events`, {
      milestone: "FIRST_CRACK_START",
      occurredAt: "2026-08-01T10:09:00.000Z",
      captureSource: "ENTERED_AFTERWARD",
    });
    expect(replacement.response.status).toBe(422);
    expect(replacement.body).toMatchObject({
      error: {
        code: "INVALID_ACTION",
        message: "This roast has not been charged, so there is nothing to measure from.",
      },
    });
    expect(await eventRows()).toEqual(before);

    const timingInPatch = await call("PATCH", `/api/roasts/${roastId}`, {
      firstCrackSeconds: 540,
    });
    expect(timingInPatch.response.status).toBe(400);
    expect(await eventRows()).toEqual(before);

    // This Worker suite shares one Miniflare storage instance across its tests.
    // Remove only this test's fixture so the full-loop test still starts empty.
    await env.DB.prepare("DELETE FROM roasts WHERE id = ?").bind(roastId).run();
    await env.DB.prepare("DELETE FROM green_lots WHERE id = ?").bind(lotId).run();
  });

  it("preserves the complete D1/R2 production path and its invariants", async () => {
    const createdLot = await call("POST", "/api/lots", {
      name: "Cloud Kenya Kiambu AA", origin: "Kenya", process: "Washed",
      remainingGrams: 5000, densityGramsPerLitre: 705, moisturePct: 10.7,
    });
    expect(createdLot.response.status).toBe(201);
    const lotId = (createdLot.body as { lot: { id: string } }).lot.id;

    const machines = (await call("GET", "/api/machines")).body as Machine[];
    const machine = machines.find((candidate) => candidate.name === "Kaleido M10")!;
    const profiles = (await call("GET", `/api/machines/${machine.id}/profiles`))
      .body as MachineBatchProfileSummary[];
    const profileId = profiles.find((candidate) => candidate.nominalBatchSizeG === 800)!.id;

    expect((await call("POST", "/api/plans/resolve", {
      machineBatchProfileId: profileId, greenLotId: lotId, cupGoal: "OMNI",
    })).response.status).toBe(422);
    const resolved = referencePlan(lotId, profileId);
    expect(resolved.status).toBe("RESOLVED");
    if (resolved.status !== "RESOLVED") throw new Error("Plan did not resolve.");
    const accepted: AcceptedRoastPlanSnapshot = {
      resolution: resolved,
      display: {
        chargeBias: resolved.decision.finalChargeBias ?? "STANDARD", cupGoal: "OMNI",
        chargeTempC: { low: "198", high: "202" }, drying: { low: "255", high: "275" },
        maillard: { low: "190", high: "215" }, development: { low: "65", high: "80" },
        deltaBtC: { low: "7", high: "10" }, referenceRoastId: null,
      },
      acceptedAt: "2026-08-29T09:55:00.000Z",
    };

    const created = await call("POST", "/api/roasts", {
      greenLotId: lotId, newLotName: null, roasterId: machine.id,
      machineBatchProfileId: profileId, roastDate: "2026-08-29",
      greenInGrams: 1000, curvePhotoUrl: null, plan: accepted,
    });
    expect(created.response.status).toBe(201);
    const roastId = (created.body as { roast: RoastDetailRest }).roast.id;
    expect((created.body as { affected: { greenLotRemainingGrams: number } }).affected.greenLotRemainingGrams)
      .toBe(4000);

    const refusedCreate = await call("POST", "/api/roasts", {
      greenLotId: lotId, newLotName: null, roasterId: "missing-machine",
      machineBatchProfileId: profileId, roastDate: "2026-08-29",
      greenInGrams: 700, curvePhotoUrl: null, plan: accepted,
    });
    expect(refusedCreate.response.status).toBe(422);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM roast_core WHERE green_lot_id = ?")
      .bind(lotId).first<{ n: number }>())!.n).toBe(1);
    expect((await env.DB.prepare("SELECT remaining_grams FROM green_lots WHERE id = ?")
      .bind(lotId).first<{ remaining_grams: number }>())!.remaining_grams).toBe(4000);

    // This create queues a new-lot INSERT before the missing-machine guard.
    // The absent row proves a false guard rolls back the complete D1 batch,
    // including statements that ran before the guard itself.
    const failedAfterWrite = await call("POST", "/api/roasts", {
      greenLotId: null, newLotName: "Guard Rollback Sentinel",
      roasterId: "missing-machine", machineBatchProfileId: profileId,
      roastDate: "2026-08-29", greenInGrams: 700, curvePhotoUrl: null,
      plan: accepted,
    });
    expect(failedAfterWrite.response.status).toBe(422);
    expect(await env.DB.prepare("SELECT id FROM green_lots WHERE name = ?")
      .bind("Guard Rollback Sentinel").first()).toBeNull();

    // Two deliberately stale empirical snapshots update independent axes.
    // Field-scoped D1 writes must preserve every successful update.
    const empirical = new D1EmpiricalRepository(env.DB);
    const staleExecution = (await empirical.roast(roastId))!;
    const staleDescriptive = structuredClone(staleExecution);
    const staleTechnical = structuredClone(staleExecution);
    const stalePreference = structuredClone(staleExecution);
    const descriptive: NonNullable<PersistedRoastEmpiricalOutcome["descriptive"]> = {
      structuredOutcomes: ["SWEET_AND_CLEAR"], flavourDescriptors: ["Blackcurrant"],
      sweetness: 8, acidity: 8, bitterness: 1, body: 7, clarity: 8,
      roastiness: 1, aftertaste: 8, notes: "Independent descriptive write.",
    };
    const preference: NonNullable<PersistedRoastEmpiricalOutcome["preference"]> = {
      preference: "LIKED", targetFit: "GOOD_FIT", worksForBlack: true,
      worksForMilk: false, approvedForRepeat: true, preferredReference: false,
      notes: "Independent preference write.",
    };
    const technical = {
      ...emptyTechnicalAssessment(),
      assessedAt: "2026-08-29T09:58:00.000Z",
    };
    await empirical.saveRoast({ ...staleExecution, execution: "CLEAN" }, ["execution"]);
    await empirical.saveRoast({ ...staleDescriptive, descriptive }, ["descriptive"]);
    await empirical.saveRoast({ ...staleTechnical, technical }, ["technical"]);
    await empirical.saveRoast({ ...stalePreference, preference }, ["preference"]);
    expect(await empirical.roast(roastId)).toMatchObject({
      execution: "CLEAN", descriptive, technical, preference,
    });

    const beforeSourceChange = (await empirical.roast(roastId))!;
    await empirical.attestSource({
      id: "attestation-concurrency", roastId,
      previousClassification: "REAL_ARTIFACT",
      newClassification: "MANUALLY_ATTESTED_REAL",
      changedAt: "2026-08-29T09:59:00.000Z", note: "Concurrency regression.",
    }, null);
    await expect(empirical.saveRoast({
      ...beforeSourceChange,
      preference: { ...preference, notes: "Stale source write." },
    }, ["preference"])).rejects.toBeInstanceOf(ConcurrentWriteConflict);
    expect(await empirical.roast(roastId)).toMatchObject({
      sourceClassification: "MANUALLY_ATTESTED_REAL",
      execution: "CLEAN", descriptive, technical, preference,
    });

    for (const [milestone, occurredAt] of [
      ["CHARGE", "2026-08-29T10:00:00.000Z"],
      ["DRY_END", "2026-08-29T10:04:15.000Z"],
      ["FIRST_CRACK_START", "2026-08-29T10:08:30.000Z"],
      ["DROP", "2026-08-29T10:09:50.000Z"],
    ] as const)
      expect((await call("POST", `/api/roasts/${roastId}/events`, {
        milestone, occurredAt, captureSource: "CAPTURED_LIVE",
      })).response.status).toBe(200);

    const duplicateDrop = await call("POST", `/api/roasts/${roastId}/events`, {
      milestone: "DROP", occurredAt: "2026-08-29T10:10:00.000Z", captureSource: "CAPTURED_LIVE",
    });
    expect(duplicateDrop.response.status).toBe(422);
    expect((await call("GET", `/api/roasts/${roastId}/events`)).body).toHaveLength(4);

    // Force two loads at the same durable revision. A terminal save wins; B's
    // stale non-terminal replacement must conflict without deleting A's DROP
    // or regressing RESTING back to DRAFT.
    const secondRoast = await call("POST", "/api/roasts", {
      greenLotId: lotId, newLotName: null, roasterId: machine.id,
      machineBatchProfileId: profileId, roastDate: "2026-08-29",
      greenInGrams: 500, curvePhotoUrl: null, plan: accepted,
    });
    const concurrentRoastId = (secondRoast.body as { roast: RoastDetailRest }).roast.id;
    await call("POST", `/api/roasts/${concurrentRoastId}/events`, {
      milestone: "CHARGE", occurredAt: "2026-08-29T11:00:00.000Z",
      captureSource: "CAPTURED_LIVE",
    });
    const eventRepository = new D1RoastEventRepository(env.DB);
    const eventA = (await eventRepository.load(concurrentRoastId))!;
    const eventB = (await eventRepository.load(concurrentRoastId))!;
    expect(eventA.revision).toBe(eventB.revision);
    const eventBase = {
      roastId: concurrentRoastId, recordedAt: "2026-08-29T11:10:00.000Z",
      captureSource: "CAPTURED_LIVE" as const,
      initialCaptureSource: "CAPTURED_LIVE" as const,
      correctedAt: null, retractedAt: null, observations: [], abortReason: null, note: null,
    };
    await eventRepository.save({
      ...eventA.aggregate, status: "RESTING",
      events: [...eventA.aggregate.events, {
        ...eventBase, id: "event-concurrent-drop", milestone: "DROP",
        atSeconds: 600, occurredAt: "2026-08-29T11:10:00.000Z",
      }],
    }, eventA.revision);
    await expect(eventRepository.save({
      ...eventB.aggregate, status: "DRAFT",
      events: [...eventB.aggregate.events, {
        ...eventBase, id: "event-stale-dry", milestone: "DRY_END",
        atSeconds: 240, occurredAt: "2026-08-29T11:04:00.000Z",
      }],
    }, eventB.revision)).rejects.toBeInstanceOf(ConcurrentWriteConflict);
    const afterStaleEvent = (await eventRepository.load(concurrentRoastId))!;
    expect(afterStaleEvent.aggregate.status).toBe("RESTING");
    expect(afterStaleEvent.aggregate.events.map((event) => event.id))
      .toContain("event-concurrent-drop");
    expect(afterStaleEvent.aggregate.events.map((event) => event.id))
      .not.toContain("event-stale-dry");

    const cupped = await call("POST", `/api/roasts/${roastId}/cupping`, {
      score: { fragranceAroma: 8, flavour: 8.5, aftertaste: 8, acidity: 8.25,
        body: 7.5, balance: 8, overall: 8.5 },
      notes: "Blackcurrant and hard candy.", tastingNotes: ["Blackcurrant"],
      primaryOutcome: "SWEET_AND_CLEAR",
      approval: { cuppingVerdict: "APPROVED", isReference: true },
    });
    expect(cupped.response.status).toBe(200);
    expect(cupped.body).toMatchObject({ cuppingVerdict: "APPROVED", isReference: true });

    const next = (await call("POST", "/api/plans/resolve", {
      machineBatchProfileId: profileId, greenLotId: lotId, cupGoal: "OMNI",
    })).body as ResolvePlanResponse;
    expect(next.status).toBe("RESOLVED");
    expect(next.basis.kind).toBe("COPIED_FROM_REFERENCE");
    expect(next.sameLotPlanBasis?.sourceRoastId).toBe(roastId);

    const bytes = new TextEncoder().encode("private-r2-curve");
    const upload = await worker.fetch(new Request(
      `https://worker.test/api/roasts/${roastId}/attachments?kind=CURVE_SCREENSHOT`,
      { method: "POST", headers: { "content-type": "image/png",
        "x-artifact-filename": encodeURIComponent("curve.png") }, body: bytes },
    ), env);
    expect(upload.status).toBe(200);
    const uploadBody = (await upload.json()) as { id: string; contentHash: string };
    expect(uploadBody).not.toHaveProperty("storageKey");
    const attachmentId = uploadBody.id;
    const content = await worker.fetch(
      new Request(`https://worker.test/api/attachments/${attachmentId}/content`), env,
    );
    expect(content.status).toBe(200);
    expect(new Uint8Array(await content.arrayBuffer())).toEqual(bytes);

    const secondUpload = await worker.fetch(new Request(
      `https://worker.test/api/roasts/${roastId}/attachments?kind=CURVE_SCREENSHOT`,
      { method: "POST", headers: { "content-type": "image/png",
        "x-artifact-filename": encodeURIComponent("same-curve.png") }, body: bytes },
    ), env);
    expect(secondUpload.status).toBe(200);
    const objects = await env.ARTIFACTS.list();
    expect(objects.objects).toHaveLength(1);

    const differentBytes = new TextEncoder().encode("different-private-r2-curve");
    const differentUpload = await worker.fetch(new Request(
      `https://worker.test/api/roasts/${roastId}/attachments?kind=CURVE_SCREENSHOT`,
      { method: "POST", headers: { "content-type": "image/png",
        "x-artifact-filename": encodeURIComponent("curve.png") }, body: differentBytes },
    ), env);
    const differentBody = await differentUpload.json() as { contentHash: string };
    expect(differentUpload.status).toBe(200);
    expect(differentBody.contentHash).not.toBe(uploadBody.contentHash);
    expect((await env.ARTIFACTS.list()).objects).toHaveLength(2);

    const sharedFailure = await worker.fetch(new Request(
      "https://worker.test/api/roasts/missing-roast/attachments?kind=CURVE_SCREENSHOT",
      { method: "POST", headers: { "content-type": "image/png",
        "x-artifact-filename": encodeURIComponent("shared.png") }, body: bytes },
    ), env);
    expect(sharedFailure.status).toBe(404);
    expect((await env.ARTIFACTS.list()).objects).toHaveLength(2);

    const uniqueFailure = await worker.fetch(new Request(
      "https://worker.test/api/roasts/missing-roast/attachments?kind=CURVE_SCREENSHOT",
      { method: "POST", headers: { "content-type": "image/png",
        "x-artifact-filename": encodeURIComponent("unique.png") },
      body: new TextEncoder().encode("newly-created-then-refused") },
    ), env);
    expect(uniqueFailure.status).toBe(404);
    expect(await env.DB.prepare("SELECT id FROM roast_attachments WHERE file_name = 'unique.png'")
      .first()).toBeNull();
    // Distributed rollback retains this harmless orphan: deleting it eagerly
    // could race with another request adopting the same content hash.
    expect((await env.ARTIFACTS.list()).objects).toHaveLength(3);

    // Exact interleaving: A creates bytes, B adopts and commits metadata, then
    // A's metadata write fails and executes its rollback decision.
    const raceBytes = new TextEncoder().encode("concurrently-adopted-r2-object");
    const r2 = new R2ArtifactStore(env.ARTIFACTS);
    const createdByA = await r2.put(raceBytes);
    expect(createdByA).toMatchObject({ created: true, rollbackDeletionSafe: false });
    const adoptedByB = await worker.fetch(new Request(
      `https://worker.test/api/roasts/${roastId}/attachments?kind=CURVE_SCREENSHOT`,
      { method: "POST", headers: { "content-type": "application/octet-stream",
        "x-artifact-filename": encodeURIComponent("adopted.bin") }, body: raceBytes },
    ), env);
    expect(adoptedByB.status).toBe(200);
    const adoptedId = (await adoptedByB.json() as { id: string }).id;
    let rollbackDeletes = 0;
    const aStore: ArtifactStore = {
      put: async () => createdByA,
      read: (key) => r2.read(key),
      remove: async (key) => { rollbackDeletes += 1; await r2.remove(key); },
    };
    await expect(storeAttachment(
      { service: createD1EmpiricalService(empirical), store: aStore },
      { roastId: "missing-roast", kind: "OTHER", fileName: "a.bin",
        mediaType: "application/octet-stream", bytes: raceBytes },
    )).rejects.toThrow(/No empirical roast/);
    expect(rollbackDeletes).toBe(0);
    const adoptedContent = await worker.fetch(
      new Request(`https://worker.test/api/attachments/${adoptedId}/content`), env,
    );
    expect(new Uint8Array(await adoptedContent.arrayBuffer())).toEqual(raceBytes);

    const attachmentCountBeforeFailedPut = (await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM roast_attachments",
    ).first<{ n: number }>())!.n;
    const failedPutStore: ArtifactStore = {
      put: async () => { throw new Error("Injected R2 PUT failure."); },
      read: (key) => r2.read(key), remove: (key) => r2.remove(key),
    };
    await expect(storeAttachment(
      { service: createD1EmpiricalService(empirical), store: failedPutStore },
      { roastId, kind: "OTHER", fileName: "never-stored.bin",
        mediaType: "application/octet-stream", bytes: new Uint8Array([1, 2, 3]) },
    )).rejects.toThrow(/Injected R2 PUT failure/);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM roast_attachments")
      .first<{ n: number }>())!.n).toBe(attachmentCountBeforeFailedPut);

    const review = await call("GET", `/api/roasts/${roastId}/review`);
    for (const attachment of (review.body as { attachments: unknown[] }).attachments)
      expect(attachment).not.toHaveProperty("storageKey");

    const immutable = await env.DB.prepare(
      "UPDATE roast_attachments SET file_name = 'changed' WHERE id = ?",
    ).bind(attachmentId).run().then(() => false, () => true);
    expect(immutable).toBe(true);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM atomic_guards").first<{ n: number }>())!.n)
      .toBe(0);
  });

  /**
   * The manual starting point, on D1, with the same rules as on SQLite.
   *
   * LAST IN THE FILE ON PURPOSE. This suite shares one D1 database across its
   * tests, and the ones above count rows; adding roasts ahead of them would
   * break assertions that have nothing to do with this feature.
   *
   * PARITY IS THE CLAIM. The eligibility rules, the profile boundary and the
   * refusal once same-lot history exists are all domain code shared by both
   * paths; what this proves is that D1 supplies the same FACTS to it — in
   * particular the source classification, which lives in `empirical_roasts` and
   * is read there by both repositories. A candidate that only production
   * believes in would be the worst possible bug in this feature.
   */
  it("borrows a previous roast by hand through the D1 path, under the same rules", async () => {
    const machines = (await call("GET", "/api/machines")).body as Machine[];
    const machine = machines.find((candidate) => candidate.name === "Kaleido M10")!;
    const profiles = (await call("GET", `/api/machines/${machine.id}/profiles`))
      .body as MachineBatchProfileSummary[];
    const profile800 = profiles.find((p) => p.nominalBatchSizeG === 800)!.id;
    const profile600 = profiles.find((p) => p.nominalBatchSizeG === 600)!.id;

    const newLot = async (name: string, process: string, density: number) =>
      ((await call("POST", "/api/lots", {
        name, origin: "Somewhere", process,
        remainingGrams: 5000, densityGramsPerLitre: density, moisturePct: 10.5,
      })).body as { lot: { id: string } }).lot.id;

    const resolve = async (greenLotId: string, profileId: string, action?: unknown) =>
      await call("POST", "/api/plans/resolve", {
        machineBatchProfileId: profileId, greenLotId, cupGoal: "OMNI",
        ...(action ? { action } : {}),
      });

    const runRoast = async (
      greenLotId: string, profileId: string, resolution: ResolvePlanResponse,
    ) => {
      const created = await call("POST", "/api/roasts", {
        greenLotId, newLotName: null, roasterId: machine.id,
        machineBatchProfileId: profileId, roastDate: "2026-08-29",
        greenInGrams: 800, curvePhotoUrl: null,
        plan: {
          resolution,
          display: {
            chargeBias: resolution.decision.finalChargeBias ?? "STANDARD", cupGoal: "OMNI",
            chargeTempC: { low: "198", high: "202" }, drying: { low: "255", high: "275" },
            maillard: { low: "190", high: "215" }, development: { low: "65", high: "80" },
            deltaBtC: { low: "7", high: "10" }, referenceRoastId: null,
          },
          acceptedAt: "2026-08-29T09:55:00.000Z",
        } satisfies AcceptedRoastPlanSnapshot,
      });
      expect(created.response.status).toBe(201);
      const roastId = (created.body as { roast: RoastDetailRest }).roast.id;
      for (const [milestone, occurredAt] of [
        ["CHARGE", "2026-08-29T10:00:00.000Z"],
        ["DROP", "2026-08-29T10:09:43.000Z"],
      ] as const)
        expect((await call("POST", `/api/roasts/${roastId}/events`, {
          milestone, occurredAt, captureSource: "CAPTURED_LIVE",
        })).response.status).toBe(200);
      return roastId;
    };

    const honeyLot = await newLot("Cloud Ethiopia Worka", "Honey", 818);
    const honeyPlan = referencePlan(honeyLot, profile800);
    const honeyRoast = await runRoast(honeyLot, profile800, honeyPlan);

    // A second Honey roast at 600 g, which must stay out of reach.
    const smallLot = await newLot("Cloud Small Honey", "Honey", 820);
    const smallPlan = referencePlan(smallLot, profile600, 600);
    const smallRoast = await runRoast(smallLot, profile600, smallPlan);

    const redHoney = await newLot("Cloud Costa Rica Sonora", "Red Honey", 812);
    expect((await resolve(redHoney, profile800)).response.status).toBe(422);

    const listed = (await call(
      "GET",
      `/api/plans/starting-points?machineBatchProfileId=${encodeURIComponent(profile800)}` +
        `&greenLotId=${encodeURIComponent(redHoney)}`,
    )).body as StartingPointsResponse;
    const selectableIds = listed.candidates
      .filter((candidate) => candidate.selectable)
      .map((candidate) => candidate.roastId);
    expect(selectableIds).toContain(honeyRoast);
    expect(selectableIds).not.toContain(smallRoast);
    // Present, labelled, and with no path to being borrowed.
    expect(listed.candidates.find((c) => c.roastId === smallRoast)).toMatchObject({
      selectable: false,
      notSelectableBecause: "Different batch profile · context only.",
    });

    // The profile boundary refuses the 600 g roast even when asked directly.
    expect((await resolve(redHoney, profile800, {
      kind: "USE_STARTING_POINT", roastId: smallRoast,
    })).response.status).toBe(422);

    const borrowed = (await resolve(redHoney, profile800, {
      kind: "USE_STARTING_POINT", roastId: honeyRoast,
    })).body as ResolvePlanResponse;
    expect(borrowed.basis).toEqual({
      kind: "MANUAL_STARTING_POINT", sourceRoastId: honeyRoast,
    });
    expect(borrowed.startingPoint?.chosen).toMatchObject({
      sourceLotName: "Cloud Ethiopia Worka",
      sourceProcess: "Honey",
      sourceMachineBatchProfileId: profile800,
      chosenManually: true,
    });
    // The current coffee still owns its own numbers and its own profile.
    expect(borrowed.machineBatchProfileId).toBe(profile800);
    expect(borrowed.resolvedPlan!.resolvedSequence)
      .toEqual(honeyPlan.resolvedPlan!.resolvedSequence);
    expect(borrowed.resolvedPlan!.resolvedTargets)
      .toEqual(honeyPlan.resolvedPlan!.resolvedTargets);

    /* -- Real same-lot evidence takes over ---------------------------------- */
    const redRoast = await runRoast(redHoney, profile800, borrowed);
    expect((await call("POST", `/api/roasts/${redRoast}/cupping`, {
      score: { fragranceAroma: 8, flavour: 8.5, aftertaste: 8, acidity: 8.25,
        body: 7.5, balance: 8, overall: 8.5 },
      notes: "Sweet and clear.", tastingNotes: ["Caramel"],
      primaryOutcome: "SWEET_AND_CLEAR",
      approval: { cuppingVerdict: "APPROVED", isReference: true },
    })).response.status).toBe(200);

    const next = (await resolve(redHoney, profile800)).body as ResolvePlanResponse;
    expect(next.basis).toEqual({
      kind: "COPIED_FROM_REFERENCE", sourceRoastId: redRoast,
    });
    expect(next.startingPoint?.offerable).toBe(false);
    expect((await resolve(redHoney, profile800, {
      kind: "USE_STARTING_POINT", roastId: honeyRoast,
    })).response.status).toBe(422);
  });


  /**
   * Elapsed entered-afterward timings, on D1, under the same rules.
   *
   * The constraint that used to make this impossible lives in the schema, so
   * proving it on SQLite proves nothing about production. Migration 0004 has to
   * admit the same three shapes, and the Worker has to write them.
   */
  it("records elapsed entered-afterward timings through the D1 path", async () => {
    const machines = (await call("GET", "/api/machines")).body as Machine[];
    const machine = machines.find((candidate) => candidate.name === "Kaleido M10")!;
    const lot = ((await call("POST", "/api/lots", {
      name: "Cloud Elapsed Lot", origin: "Somewhere", process: "Washed",
      remainingGrams: 5000, densityGramsPerLitre: 800, moisturePct: 10.5,
    })).body as { lot: { id: string } }).lot.id;

    const created = await call("POST", "/api/roasts", {
      greenLotId: lot, newLotName: null, roasterId: machine.id,
      machineBatchProfileId: null, roastDate: "2026-08-30",
      greenInGrams: 1000, curvePhotoUrl: null, plan: null,
    });
    expect(created.response.status).toBe(201);
    const roastId = (created.body as { roast: RoastDetailRest }).roast.id;

    // "9:05 after charge", with no CHARGE observation to tie it to.
    const fc = await call("POST", `/api/roasts/${roastId}/events`, {
      milestone: "FIRST_CRACK_START", atSeconds: 545,
      captureSource: "ENTERED_AFTERWARD",
    });
    expect(fc.response.status).toBe(200);
    expect(fc.body).toMatchObject({
      atSeconds: 545, occurredAt: null,
      captureSource: "ENTERED_AFTERWARD",
      initialCaptureSource: "ENTERED_AFTERWARD",
    });

    const drop = await call("POST", `/api/roasts/${roastId}/events`, {
      milestone: "DROP", atSeconds: 595, captureSource: "ENTERED_AFTERWARD",
    });
    expect(drop.response.status).toBe(200);

    // Durable, and with nothing conjured to hold them.
    const listed = (await call("GET", `/api/roasts/${roastId}/events`)).body as
      { milestone: string; atSeconds: number; occurredAt: string | null }[];
    expect(listed.map((event) => event.milestone))
      .toEqual(["FIRST_CRACK_START", "DROP"]);
    expect(listed.every((event) => event.occurredAt === null)).toBe(true);
    expect((await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM roast_events WHERE roast_id = ? AND milestone = 'CHARGE'",
    ).bind(roastId).first<{ n: number }>())!.n).toBe(0);

    // The same forgeries the local path refuses.
    expect((await call("POST", `/api/roasts/${roastId}/events`, {
      milestone: "FIRST_CRACK_START", atSeconds: 545, captureSource: "CAPTURED_LIVE",
    })).response.status).toBe(400);
    expect((await call("POST", `/api/roasts/${roastId}/events`, {
      milestone: "CHARGE", atSeconds: 0, captureSource: "ENTERED_AFTERWARD",
    })).response.status).toBe(400);

    // Corrected in its own terms, and still entered afterward.
    const fcId = (fc.body as { id: string }).id;
    const corrected = await call("PATCH", `/api/roasts/${roastId}/events/${fcId}`, {
      atSeconds: 550,
    });
    expect(corrected.response.status).toBe(200);
    expect(corrected.body).toMatchObject({
      atSeconds: 550, occurredAt: null, captureSource: "ENTERED_AFTERWARD",
    });
  });

});
