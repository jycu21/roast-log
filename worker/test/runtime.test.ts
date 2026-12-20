import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import worker from "../index";
import { createWorkerRoastLogApp, type WorkerRoastLogApp } from "../app";
import type {
  Roaster,
  Machine,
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

});
