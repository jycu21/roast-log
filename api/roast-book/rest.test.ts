import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRoastLogApp, type RoastLogApp } from "../app";
import type {
  CreateRoastRecordRequest,
  Lot,
  Plan,
  PlanFields,
  RoastRecord,
  Roaster,
  RunSheetRow,
  SaveCuppingRequest,
  SaveRoastRecordRequest,
} from "../../src/shared/api/contracts";

let directory: string;
let app: RoastLogApp;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "roast-book-"));
  app = createRoastLogApp({ dataDir: directory });
});

afterEach(() => {
  app.close();
  rmSync(directory, { recursive: true, force: true });
});

const call = async <T = never>(method: string, path: string, body?: unknown) => {
  const response = await app.handle(new Request(`http://local${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  }));
  return { status: response.status, body: (await response.json()) as T };
};

const row = (id: string, seconds: number, stage: string, heat: number | null): RunSheetRow => ({
  id, time: { kind: "CLOCK", seconds }, stage, watchFor: "", settings: { heat },
});

const setUp = async () => {
  const lot = (await call<Lot>("POST", "/api/green-lots", {
    name: "Rwanda Inzovu Peaberry", shortName: "Inzovu PB", origin: "Rwanda", region: null, variety: null,
    altitudeMinM: null, altitudeMaxM: null, supplier: null, cropYear: null, receivedDate: null, process: "Washed",
    receivedGrams: 10000, densityGramsPerLitre: null, moisturePct: null,
  })).body;
  const [roaster] = (await call<Roaster[]>("GET", "/api/roasters")).body;
  return { lot, roaster: roaster! };
};

const planOf = (lot: Lot, roaster: Roaster): PlanFields => ({
  lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: "2026-12-12", sourceKind: "BLANK", sourceRoastId: null,
  sourceRows: [], chargeC: 214, rows: [row("a", 0, "Charge", 70), row("b", 390, "Maillard", 65)],
});

const quickOf = (lot: Lot, roaster: Roaster, plan: Plan | null): CreateRoastRecordRequest => ({
  planId: plan?.id ?? null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000,
  roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00+08:00",
});

const fieldsOf = (plan: Plan | null): SaveRoastRecordRequest => ({
  roastedGrams: 862, dropTempC: 201, dryEndSeconds: 292, firstCrackSeconds: 514, dropSeconds: 596,
  chargeGrams: 1000, chargeC: 214, colour: { bean: 69, ground: 75 },
  sourceKind: "PLAN", sourceRows: plan?.rows ?? [],
  rows: [{ ...row("a", 0, "Charge", 70), why: "" }, { ...row("b", 380, "Maillard", 60), why: "Smelled bread early" }],
  notes: "Crack was loud and even.", finish: true,
});

/** Quick record, then finish the details. */
const record = async (lot: Lot, roaster: Roaster, plan: Plan | null): Promise<RoastRecord> => {
  const draft = (await call<RoastRecord>("POST", "/api/roast-records", quickOf(lot, roaster, plan))).body;
  return (await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, fieldsOf(plan))).body;
};

const cuppingOf = (overrides: Partial<SaveCuppingRequest> = {}): SaveCuppingRequest => ({
  cuppedOn: "2026-12-17", cups: 1,
  attributes: { fragrance: 7, aroma: 7, flavour: 7, aftertaste: 7, acidity: 6, sweetness: 6, mouthfeel: 6, overall: 6 },
  nonUniform: 0, defective: 0, aroma: [{ word: "jasmine", family: "Floral", group: "Floral" }], flavour: [],
  acidity: 9, acidityWords: "bright", sweetness: 8, sweetnessWords: "", mainTastes: ["SWEET"], mouthfeel: [],
  verdict: "SLIGHTLY_LIGHT", overallImpression: "Clean and sweet.", nextRoast: "Drop 10 s later.",
  ...overrides,
});

describe("plans", () => {
  it("starts from an earlier roast of the lot, and names which one", async () => {
    const { lot, roaster } = await setUp();
    const earlier = await record(lot, roaster, null);
    const fields: PlanFields = { ...planOf(lot, roaster), sourceKind: "ROAST", sourceRoastId: earlier.id, sourceRows: earlier.rows.map(({ why: _, ...row }) => row) };
    const plan = await call<Plan>("POST", "/api/plans", fields);
    expect(plan.status).toBe(201);
    expect((await call<Plan>("GET", `/api/plans/${plan.body.id}`)).body).toMatchObject({ sourceKind: "ROAST", sourceRoastId: earlier.id });
    expect((await call("POST", "/api/plans", { ...fields, sourceRoastId: null })).status).toBe(400);
  });

  it("stays editable until its roast is recorded, then is locked", async () => {
    const { lot, roaster } = await setUp();
    const plan = (await call<Plan>("POST", "/api/plans", planOf(lot, roaster))).body;
    const edited = await call<Plan>("PUT", `/api/plans/${plan.id}`, { ...planOf(lot, roaster), chargeC: 215 });
    expect(edited.body.chargeC).toBe(215);
    expect((await call<{ plans: Plan[] }>("GET", `/api/plans?lotId=${lot.id}`)).body.plans).toHaveLength(1);

    const roast = await call<RoastRecord>("POST", "/api/roast-records", quickOf(lot, roaster, edited.body));
    expect(roast.status).toBe(201);
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).body.roastId).toBe(roast.body.id);
    expect((await call("PUT", `/api/plans/${plan.id}`, planOf(lot, roaster))).status).toBe(409);
    expect((await call("POST", "/api/roast-records", quickOf(lot, roaster, edited.body))).status).toBe(409);
    expect((await call<{ plans: Plan[] }>("GET", `/api/plans?lotId=${lot.id}`)).body.plans).toEqual([]);
  });

  it("keeps the plan as it was when the roast differed from it", async () => {
    const { lot, roaster } = await setUp();
    const plan = (await call<Plan>("POST", "/api/plans", planOf(lot, roaster))).body;
    const roast = await record(lot, roaster, plan);
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).body.rows).toEqual(plan.rows);
    expect(roast.rows[1]).toMatchObject({ time: { kind: "CLOCK", seconds: 380 }, settings: { heat: 60 }, why: "Smelled bread early" });
    expect(roast.sourceRows).toEqual(plan.rows);
  });
});

describe("roast records", () => {
  it("reads back every recorded field and counts the charge off stock", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    expect(roast).toMatchObject({
      number: "R-001", lotTitle: "Inzovu PB", roasterName: roaster.name, chargeGrams: 1000, roastedGrams: 862,
      dryEndSeconds: 292, firstCrackSeconds: 514, dropSeconds: 596, colour: { bean: 69, ground: 75 }, dropTempC: 201,
      notes: "Crack was loud and even.", score: null, savedAsProfile: false,
    });
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBe(9000);
    const second = await record(lot, roaster, null);
    expect(second.number).toBe("R-002");
    const list = (await call<{ roasts: RoastRecord[] }>("GET", `/api/roast-records?lotId=${lot.id}`)).body.roasts;
    expect(list.map((r) => r.number)).toEqual(["R-002", "R-001"]);
  });

  it("corrects milestones and colour without losing the earlier entry", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const saved = await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}`, {
      ...fieldsOf(null), firstCrackSeconds: 520, dropSeconds: null, colour: { bean: 70, ground: null },
    });
    expect(saved.body).toMatchObject({ firstCrackSeconds: 520, dropSeconds: null, colour: { bean: 70, ground: null } });
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(app.paths.databasePath);
    const events = db.prepare("SELECT milestone, at_seconds, retracted_at IS NOT NULL AS gone FROM roast_events ORDER BY recorded_at, milestone").all();
    db.close();
    expect(events).toEqual([
      { milestone: "DROP", at_seconds: 596, gone: 1 },
      { milestone: "FIRST_CRACK_START", at_seconds: 514, gone: 1 },
      { milestone: "FIRST_CRACK_START", at_seconds: 520, gone: 0 },
    ]);
  });

  it("scores a cupping on SCA-104 and keeps the rest days", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const cupped = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf())).body;
    expect(cupped.cupping).toMatchObject({ form: "SCA_104", sum: 52, raw: 86.875, score: 87, restDays: 5, verdict: "SLIGHTLY_LIGHT" });
    expect(cupped).toMatchObject({ score: 87, cuppedOn: "2026-12-17", nextRoast: "Drop 10 s later." });

    const five = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({ cups: 5, nonUniform: 1, defective: 1 }))).body;
    expect(five.cupping?.score).toBe(81);
    const one = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({ nonUniform: 1 }))).body;
    expect(one.cupping).toMatchObject({ score: 87, nonUniform: 0 });
  });

  it("refuses a sixth tasting note", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const note = { word: "apple", family: null, group: null };
    const response = await call("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({ flavour: Array(6).fill(note) }));
    expect(response.status).toBe(400);
  });
});

describe("lot profiles", () => {
  it("keeps one per batch size, built from the roast as roasted", async () => {
    const { lot, roaster } = await setUp();
    const first = await record(lot, roaster, null);
    const second = await record(lot, roaster, null);
    expect((await call<RoastRecord>("PUT", `/api/roast-records/${first.id}/profile`)).body.savedAsProfile).toBe(true);
    await call("PUT", `/api/roast-records/${second.id}/profile`);
    const { profiles } = (await call<{ profiles: { roastNumber: string; grams: number; rows: RunSheetRow[] }[] }>(
      "GET", `/api/lot-profiles?lotId=${lot.id}`)).body;
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ roastNumber: "R-002", grams: 1000, chargeC: 214, firstCrackSeconds: 514 });
    expect(profiles[0]!.rows[1]).not.toHaveProperty("why");
    expect((await call<RoastRecord>("GET", `/api/roast-records/${first.id}`)).body.savedAsProfile).toBe(false);
  });

  it("saves the next-roast note on its own", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const saved = await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/next-roast`, { nextRoast: " Drop later. " });
    expect(saved.body.nextRoast).toBe("Drop later.");
    expect((await call("GET", "/api/roast-records/roast-missing")).status).toBe(404);
  });
});

describe("quick record", () => {
  it("saves a draft with only the lot and green weight, starting its sheet from the plan", async () => {
    const { lot, roaster } = await setUp();
    const plan = (await call<Plan>("POST", "/api/plans", planOf(lot, roaster))).body;
    const draft = (await call<RoastRecord>("POST", "/api/roast-records", quickOf(lot, roaster, plan))).body;
    expect(draft).toMatchObject({
      number: "R-001", draft: true, chargeGrams: 1000, roastedGrams: null, chargeC: 214,
      roastedAt: "2026-12-12T10:14:00+08:00", sourceKind: "PLAN", sourceRows: plan.rows,
    });
    expect(draft.rows.map((r) => r.why)).toEqual(["", ""]);
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBe(9000);
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).body.roastId).toBe(draft.id);
    expect((await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records")).body.roasts).toEqual([]);
    expect((await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records?drafts=1")).body.roasts.map((r) => r.id)).toEqual([draft.id]);
  });

  it("saves the roasted weight on its own and refuses one that is not less than the green weight", async () => {
    const { lot, roaster } = await setUp();
    const draft = (await call<RoastRecord>("POST", "/api/roast-records", quickOf(lot, roaster, null))).body;
    const heavy = await call<{ error: { message: string } }>("PUT", `/api/roast-records/${draft.id}/roasted-weight`, { roastedGrams: 1000 });
    expect(heavy.status).toBe(409);
    expect(heavy.body.error.message).toBe("Roasted weight must be less than 1000 g.");
    const saved = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}/roasted-weight`, { roastedGrams: 876.4 });
    expect(saved.body).toMatchObject({ roastedGrams: 876.4, draft: true });
  });

  it("stays a draft when saved to finish later, and leaves the pending list when finished", async () => {
    const { lot, roaster } = await setUp();
    const draft = (await call<RoastRecord>("POST", "/api/roast-records", quickOf(lot, roaster, null))).body;
    const later = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, { ...fieldsOf(null), finish: false });
    expect(later.body.draft).toBe(true);
    const done = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, fieldsOf(null));
    expect(done.body.draft).toBe(false);
    expect((await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records?drafts=1")).body.roasts).toEqual([]);
  });

  it("deletes a draft with its photo, puts its weight back and opens its plan again", async () => {
    const { lot, roaster } = await setUp();
    const plan = (await call<Plan>("POST", "/api/plans", planOf(lot, roaster))).body;
    const draft = (await call<RoastRecord>("POST", "/api/roast-records", quickOf(lot, roaster, plan))).body;
    const upload = await app.handle(new Request(`http://local/api/roasts/${draft.id}/attachments?kind=CURVE_SCREENSHOT`, {
      method: "POST", body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), headers: { "content-type": "image/jpeg", "x-artifact-filename": "screen.jpg" },
    }));
    expect(upload.status).toBe(200);
    expect((await call<RoastRecord>("GET", `/api/roast-records/${draft.id}`)).body.photoId).not.toBeNull();

    const gone = await app.handle(new Request(`http://local/api/roast-records/${draft.id}`, { method: "DELETE" }));
    expect(gone.status).toBe(204);
    expect((await call("GET", `/api/roast-records/${draft.id}`)).status).toBe(404);
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBe(10000);
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).body.roastId).toBeNull();
  });

  it("deletes a finished roast with its photo, cupping and profile, and opens its plan again", async () => {
    const { lot, roaster } = await setUp();
    const plan = (await call<Plan>("POST", "/api/plans", planOf(lot, roaster))).body;
    const roast = await record(lot, roaster, plan);
    const upload = await app.handle(new Request(`http://local/api/roasts/${roast.id}/attachments?kind=CURVE_SCREENSHOT`, {
      method: "POST", body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), headers: { "content-type": "image/jpeg", "x-artifact-filename": "screen.jpg" },
    }));
    expect(upload.status).toBe(200);
    expect((await call("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf())).status).toBe(200);
    expect((await call("PUT", `/api/roast-records/${roast.id}/profile`)).status).toBe(200);

    const gone = await app.handle(new Request(`http://local/api/roast-records/${roast.id}`, { method: "DELETE" }));
    expect(gone.status).toBe(204);
    expect((await call("GET", `/api/roast-records/${roast.id}`)).status).toBe(404);
    expect((await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records")).body.roasts).toEqual([]);
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBe(10000);
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).body.roastId).toBeNull();
  });

  it("deletes a roast that an old comparison or experiment points at", async () => {
    const { lot, roaster } = await setUp();
    const first = await record(lot, roaster, null);
    const second = await record(lot, roaster, null);
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(app.paths.databasePath);
    db.prepare(`INSERT INTO roast_comparisons (id, roast_a_id, roast_b_id, evaluation_method, blind_vs_known, evaluated_at, result, note, created_at)
      VALUES ('cmp', ?, ?, 'CUPPING', 'BLIND', '2026-12-13', 'PREFERRED_A', NULL, '2026-12-13')`).run(first.id, second.id);
    db.prepare(`INSERT INTO experiments (id, hypothesis, baseline_roast_id, intended_change, roast_id, status, created_at, source_classification)
      VALUES ('exp', 'Longer drying', ?, 'Heat 65', ?, 'PENDING_CONCLUSION', '2026-12-13', 'REAL_ARTIFACT')`).run(first.id, second.id);
    db.prepare(`INSERT INTO deferred_work_items (id, kind, status, created_at, roast_id, experiment_id)
      VALUES ('work', 'CONCLUDE_EXPERIMENT', 'PENDING', '2026-12-13', ?, 'exp')`).run(second.id);
    db.close();

    const gone = await app.handle(new Request(`http://local/api/roast-records/${first.id}`, { method: "DELETE" }));
    expect(gone.status).toBe(204);
    expect((await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records")).body.roasts.map((r) => r.id)).toEqual([second.id]);
    const again = await app.handle(new Request(`http://local/api/roast-records/${second.id}`, { method: "DELETE" }));
    expect(again.status).toBe(204);
  });

  it("lists every lot's open plans when no lot is named", async () => {
    const { lot, roaster } = await setUp();
    const plan = (await call<Plan>("POST", "/api/plans", planOf(lot, roaster))).body;
    expect((await call<{ plans: Plan[] }>("GET", "/api/plans")).body.plans.map((p) => p.id)).toEqual([plan.id]);
  });
});

describe("a database from before plans could start from a roast", () => {
  it("keeps its plans and then takes one that starts from a roast", async () => {
    const { lot, roaster } = await setUp();
    const kept = (await call<Plan>("POST", "/api/plans", planOf(lot, roaster))).body;
    const earlier = await record(lot, roaster, null);
    app.close();
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(directory, "roast-log.sqlite"));
    // The plans table as migrations/0007_roast_book.sql made it.
    db.exec(`ALTER TABLE roast_plans RENAME TO roast_plans_new;
      CREATE TABLE roast_plans (id TEXT PRIMARY KEY, lot_id TEXT NOT NULL, roaster_id TEXT NOT NULL, grams INTEGER NOT NULL,
        planned_for TEXT, source_kind TEXT NOT NULL CHECK (source_kind IN ('PROFILE', 'DEFAULT', 'BLANK')), source_roast_id TEXT,
        source_rows_json TEXT NOT NULL, charge_c REAL, rows_json TEXT NOT NULL, roast_id TEXT, updated_at TEXT NOT NULL);
      INSERT INTO roast_plans SELECT * FROM roast_plans_new;
      DROP TABLE roast_plans_new;`);
    db.close();

    app = createRoastLogApp({ dataDir: directory });
    expect((await call<Plan>("GET", `/api/plans/${kept.id}`)).body).toMatchObject({ id: kept.id, chargeC: 214 });
    const fromRoast = await call<Plan>("POST", "/api/plans", { ...planOf(lot, roaster), sourceKind: "ROAST", sourceRoastId: earlier.id });
    expect(fromRoast.status).toBe(201);
  });
});
