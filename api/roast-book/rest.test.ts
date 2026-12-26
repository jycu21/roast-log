import { plannedCheckpoints, observedCheckpoints } from "../../src/entities/run-sheet/checkpoint-evidence";
import { repeats } from "../../src/entities/run-sheet/trial";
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
    name: "Rwanda Inzovu Peaberry", origin: "Rwanda", region: null, variety: null,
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
  planRevision: plan?.revision, planId: plan?.id ?? null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000,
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
  fragranceIntensity: 10, aromaIntensity: 9, flavourIntensity: 11, aftertasteIntensity: 7, mouthfeelIntensity: 8,
  acidity: 9, acidityWords: "bright", sweetness: 8, sweetnessWords: "", mainTastes: ["SWEET"], mouthfeel: [],
  verdict: "LIGHT", overallImpression: "Clean and sweet.", nextRoast: "Drop 10 s later.",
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

  it("keeps the plan's targets, and its roast reads them", async () => {
    const { lot, roaster } = await setUp();
    const targets = { maillard: { low: 235, high: 245 }, development: { low: 60, high: 75 } };
    const plan = (await call<Plan>("POST", "/api/plans", { ...planOf(lot, roaster), targets })).body;
    expect(plan.targets).toEqual(targets);
    expect((await call<Plan>("PUT", `/api/plans/${plan.id}`, { ...planOf(lot, roaster), targets: { drying: { low: 265, high: 275 } } })).body.targets)
      .toEqual({ drying: { low: 265, high: 275 } });
    expect((await call("PUT", `/api/plans/${plan.id}`, { ...planOf(lot, roaster), targets: { drying: { low: 275, high: 265 } } })).status).toBe(400);
    const roast = await record(lot, roaster, (await call<Plan>("GET", `/api/plans/${plan.id}`)).body);
    expect(roast.planTargets).toEqual({ drying: { low: 265, high: 275 } });
    expect((await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records")).body.roasts[0]!.planTargets).toEqual({ drying: { low: 265, high: 275 } });
    expect((await record(lot, roaster, null)).planTargets).toBeNull();
  });

  it("keeps where the plan expects dry end and first crack", async () => {
    const { lot, roaster } = await setUp();
    const plan = (await call<Plan>("POST", "/api/plans", { ...planOf(lot, roaster), milestones: { dryEndC: 165, firstCrackC: 201 } })).body;
    expect(plan.milestones).toEqual({ dryEndC: 165, firstCrackC: 201 });
    expect((await call<Plan>("PUT", `/api/plans/${plan.id}`, { ...planOf(lot, roaster), milestones: { dryEndC: 160 } })).body.milestones)
      .toEqual({ dryEndC: 160 });
    expect((await call("PUT", `/api/plans/${plan.id}`, { ...planOf(lot, roaster), milestones: { dryEndC: 205, firstCrackC: 201 } })).status).toBe(400);
    expect((await call<Plan>("PUT", `/api/plans/${plan.id}`, { ...planOf(lot, roaster), milestones: { dryEndC: 160, firstCrackC: 199 } })).body.milestones)
      .toEqual({ dryEndC: 160, firstCrackC: 199 });
    // A roast keeps what its plan expected apart from its own dry end and first crack.
    const roast = await record(lot, roaster, (await call<Plan>("GET", `/api/plans/${plan.id}`)).body);
    expect(roast.planMilestones).toEqual({ dryEndC: 160, firstCrackC: 199 });
    expect((await record(lot, roaster, null)).planMilestones).toBeNull();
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
      number: "R-001", lotTitle: "Rwanda Inzovu Peaberry", roasterName: roaster.name, chargeGrams: 1000, roastedGrams: 862,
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
    const prior = db.prepare("SELECT previous_json FROM roast_record_history WHERE roast_id = ? AND revision = ?").get(roast.id, roast.revision!)!;
    db.close();
    expect(JSON.parse(String(prior.previous_json)).rawColours).toEqual(expect.arrayContaining([
      expect.objectContaining({ form: "WHOLE_BEAN", value: 69, scale: "Agtron" }),
      expect.objectContaining({ form: "GROUND", value: 75, scale: "Agtron" }),
    ]));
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
    expect(cupped.cupping).toMatchObject({ form: "SCA_104", sum: 52, raw: 86.875, score: 87, restDays: 5, verdict: "LIGHT" });
    expect(cupped).toMatchObject({ score: 87, cuppedOn: "2026-12-17", nextRoast: "Drop 10 s later." });

    const five = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({ cups: 5, nonUniform: 1, defective: 1 }))).body;
    expect(five.cupping?.score).toBe(81);
    const one = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({ nonUniform: 1 }))).body;
    expect(one.cupping).toMatchObject({ score: 87, nonUniform: 0 });
  });

  it("keeps each section's intensity, and reads older cuppings as not rated", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const cupped = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf())).body;
    expect(cupped.cupping).toMatchObject({ fragranceIntensity: 10, aromaIntensity: 9, flavourIntensity: 11, aftertasteIntensity: 7, mouthfeelIntensity: 8 });
    const { fragranceIntensity: _f, aromaIntensity: _a, flavourIntensity: _l, aftertasteIntensity: _t, mouthfeelIntensity: _m, ...older } = cuppingOf();
    const saved = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, older)).body;
    expect(saved.cupping).toMatchObject({ fragranceIntensity: null, mouthfeelIntensity: null, acidity: 9 });
  });

  it("moves a roast level saved on the old scale to the closest level", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    await call("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf());
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(app.paths.databasePath);
    db.prepare("UPDATE roast_core SET cupping_json = json_set(cupping_json, '$.verdict', 'RIGHT') WHERE roast_id = ?").run(roast.id);
    db.close();
    app.close();
    app = createRoastLogApp({ dataDir: directory });
    const again = (await call<RoastRecord>("GET", `/api/roast-records/${roast.id}`)).body;
    expect(again.cupping?.verdict).toBe("MEDIUM");
  });

  it("serves a cupping saved here on the older lot route, by its score", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const cupped = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf())).body;
    const older = await call<{ lot: { stats: { averageScore: number | null; bestScore: number | null } } }>("GET", `/api/lots/${lot.id}`);
    expect(older.body.lot.stats).toMatchObject({ averageScore: cupped.score, bestScore: cupped.score });
  });

  it("keeps the earlier cupping when the roast is cupped again on a later day, and replaces a same-day correction", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const first = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({ cuppedOn: "2026-12-17" }))).body;
    const corrected = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({ cuppedOn: "2026-12-17", overallImpression: "fixed" }))).body;
    expect(corrected.earlierCuppings).toEqual([]);
    const again = (await call<RoastRecord>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({
      cuppedOn: "2026-12-20", attributes: { fragrance: 8, aroma: 8, flavour: 8, aftertaste: 8, acidity: 8, sweetness: 8, mouthfeel: 8, overall: 8 },
    }))).body;
    expect(again.cupping?.cuppedOn).toBe("2026-12-20");
    expect(again.earlierCuppings).toEqual([{ cuppedOn: "2026-12-17", score: first.score, restDays: first.cupping!.restDays }]);
    expect((await call<RoastRecord>("GET", `/api/roast-records/${roast.id}`)).body.earlierCuppings).toHaveLength(1);
  });

  it("refuses a cupping dated before the roast", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const day = roast.roastDate.slice(0, 10);
    const before = new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const response = await call<{ error: { message: string } }>("PUT", `/api/roast-records/${roast.id}/cupping`, cuppingOf({ cuppedOn: before }));
    expect(response.status).toBe(409);
    expect(response.body.error.message).toBe("The cupping date is before the roast date.");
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
    expect((await call<RoastRecord>("PUT", `/api/roast-records/${first.id}/profile`, { name: "V4.2" })).body.savedAsProfile).toBe(true);
    await call("PUT", `/api/roast-records/${second.id}/profile`, { name: " V4.3 " });
    const { profiles } = (await call<{ profiles: { roastNumber: string; grams: number; rows: RunSheetRow[] }[] }>(
      "GET", `/api/lot-profiles?lotId=${lot.id}`)).body;
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ name: "V4.3", roastNumber: "R-002", grams: 1000, chargeC: 214, firstCrackSeconds: 514 });
    expect(profiles[0]!.rows[1]).not.toHaveProperty("why");
    expect((await call<RoastRecord>("GET", `/api/roast-records/${first.id}`)).body).toMatchObject({ savedAsProfile: false, profileName: null });
    expect((await call<RoastRecord>("GET", `/api/roast-records/${second.id}`)).body).toMatchObject({ savedAsProfile: true, profileName: "V4.3" });
  });

  it("needs a name", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    expect((await call("PUT", `/api/roast-records/${roast.id}/profile`, { name: "  " })).status).toBe(400);
    expect((await call("PUT", `/api/roast-records/${roast.id}/profile`, {})).status).toBe(400);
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
      number: "R-001", draft: true, chargeGrams: 1000, roastedGrams: null, chargeC: null,
      roastedAt: "2026-12-12T10:14:00+08:00", sourceKind: "PLAN", sourceRows: plan.rows,
    });
    expect(draft.rows).toEqual([]);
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

  it("exposes a stored CSV separately from the photo on the list and roast page", async () => {
    const { lot, roaster } = await setUp();
    const roast = await record(lot, roaster, null);
    const upload = await app.handle(new Request(`http://local/api/roasts/${roast.id}/attachments?kind=OTHER`, {
      method: "POST", body: "Timeline,Index,Time", headers: { "content-type": "text/csv", "x-artifact-filename": "roast.csv" },
    }));
    expect(upload.status).toBe(200);
    const { id } = await upload.json() as { id: string };
    expect(id).toBeTruthy();
    const list = await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records");
    expect(list.body.roasts[0]).toMatchObject({ curveCsvId: id, photoId: null });
    expect((await call<RoastRecord>("GET", `/api/roast-records/${roast.id}`)).body).toMatchObject({ curveCsvId: id, photoId: null });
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
    expect((await call("PUT", `/api/roast-records/${roast.id}/profile`, { name: "V4.3" })).status).toBe(200);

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
      INSERT INTO roast_plans SELECT id, lot_id, roaster_id, grams, planned_for, source_kind, source_roast_id,
        source_rows_json, charge_c, rows_json, roast_id, updated_at FROM roast_plans_new;
      DROP TABLE roast_plans_new;`);
    db.close();

    app = createRoastLogApp({ dataDir: directory });
    expect((await call<Plan>("GET", `/api/plans/${kept.id}`)).body).toMatchObject({ id: kept.id, chargeC: 214 });
    const fromRoast = await call<Plan>("POST", "/api/plans", { ...planOf(lot, roaster), sourceKind: "ROAST", sourceRoastId: earlier.id });
    expect(fromRoast.status).toBe(201);
  });
});

describe("recording integrity", () => {
  const path = "/api/roast-records";
  const setupPlan = async () => {
    const { lot, roaster } = await setUp();
    const plan = (await call<Plan>("POST", "/api/plans", { ...planOf(lot, roaster), chargeC: 192 })).body;
    return { lot, roaster, plan, create: { ...quickOf(lot, roaster, plan), requestId: "save-one" } };
  };

  it("replays a lost response across restart, debits once and rejects changed input", async () => {
    const { lot, create, plan } = await setupPlan();
    const first = await call<RoastRecord>("POST", path, create);
    app.close();
    app = createRoastLogApp({ dataDir: directory });
    expect(await call("POST", path, create)).toEqual(first);
    expect((await call("POST", `/api/roasts/${first.body.id}/events`, { milestone: "DROP" })).status).toBe(409);
    expect(first.body).toMatchObject({ rows: [], chargeC: null, evidence: { plannedChargeC: 192, mode: "UNKNOWN" } });
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).body.roastId).toBe(first.body.id);
    expect((await call("POST", path, { ...create, planId: null })).status).toBe(409);
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBe(9000);
    expect((await call("POST", path, { ...create, planId: null, requestId: "second" })).status).toBe(201);
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBe(8000);
  });

  it("requires an exact plan revision and explicit association, and rolls back a competing lock", async () => {
    const { lot, create, plan } = await setupPlan();
    const other = await call<Lot>("POST", "/api/green-lots", { ...lot, name: "Other lot" });
    expect((await call("POST", path, { ...create, lotId: other.body.id })).status).toBe(409);
    expect((await call("POST", path, { ...create, planRevision: undefined })).status).toBe(409);
    const edited = await call<Plan>("PUT", `/api/plans/${plan.id}`, { ...plan, chargeC: 195 });
    expect(edited.body.revision).toBe(1);
    expect((await call("POST", path, create)).status).toBe(409);
    const changed = { ...create, chargeGrams: 833.3, planRevision: 1 };
    expect((await call("POST", path, changed)).status).toBe(409);
    const results = await Promise.all(["first", "second"].map(requestId =>
      call("POST", path, { ...changed, requestId, confirmWeightDifference: true })));
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBeCloseTo(9166.7);
  });

  it("keeps untouched fields empty, saves BT without time, and preserves corrections and provenance", async () => {
    const { plan, create } = await setupPlan();
    const draft = (await call<RoastRecord>("POST", path, create)).body;
    const uri = `${path}/${draft.id}`;
    const empty = {
      ...fieldsOf(plan), chargeC: null, rows: [], roastedGrams: null, dryEndSeconds: null,
      firstCrackSeconds: null, dropSeconds: null, dropTempC: null, colour: { bean: null, ground: null },
      review: { mode: "UNKNOWN", observations: [], states: { chargeGrams: "CONFIRMED" } },
      revision: draft.revision, weightNotTaken: true,
    };
    const finished = (await call<RoastRecord>("PUT", uri, empty)).body;
    expect(finished).toMatchObject({ draft: false, rows: [], chargeC: null, evidence: { mode: "UNKNOWN" } });
    const observations = [{ state: "ESTIMATED", btC: 175, seconds: null, value: 65, controlId: "heat", stepId: "b", source: "photo" }];
    const partial = {
      ...empty, chargeC: 191, firstCrackTempC: 195, turningPointSeconds: 58, turningPointTempC: 104,
      revision: finished.revision, roastedGrams: 855, requestId: "details",
      review: { mode: "PARTIAL", observations, states: {
        chargeC: "CONFIRMED", firstCrackTempC: "CONFIRMED", roastedGrams: "ESTIMATED", chargeGrams: "CONFIRMED",
      } },
    };
    const saved = (await call<RoastRecord>("PUT", uri, partial)).body;
    expect(saved).toMatchObject({ chargeC: 191, dryEndSeconds: null, rows: [], evidence: { observations }, measuredWeightLossPct: null });
    expect((await call("PUT", uri, partial)).body).toEqual(saved);
    const unchanged = { ...partial, revision: saved.revision, requestId: "again" };
    expect((await call<RoastRecord>("PUT", uri, unchanged)).body.revision).toBe(saved.revision);
    const corrected = (await call<RoastRecord>("PUT", uri, { ...unchanged, requestId: "correction", firstCrackTempC: 196 })).body;
    expect(corrected.revision).toBe(saved.revision! + 1);
    expect((await call("PUT", uri, { ...unchanged, requestId: "late" })).status).toBe(409);
    app.close();
    app = createRoastLogApp({ dataDir: directory });
    expect((await call("GET", uri)).body).toEqual(corrected);
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).body.chargeC).toBe(192);
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(directory, "roast-log.sqlite"), { readOnly: true });
    const previous = db.prepare("SELECT previous_json FROM roast_record_history WHERE roast_id = ? AND revision = ?")
      .get(draft.id, saved.revision!)!;
    db.close();
    expect(JSON.parse(String(previous.previous_json))).toMatchObject({ firstCrackTempC: 195, evidence: { observations } });
  });

  it("guards weight corrections and never promotes a copied or estimated weight to measured loss", async () => {
    const { lot, roaster } = await setUp();
    const draft = (await call<RoastRecord>("POST", path, { ...quickOf(lot, roaster, null), chargeGrams: 500 })).body;
    const uri = `${path}/${draft.id}`;
    const weight = { requestId: "weight", revision: 0, roastedGrams: 437 };
    const weighed = await call<RoastRecord>("PUT", uri + "/roasted-weight", weight);
    expect(weighed.body.revision).toBe(1);
    expect(await call("PUT", uri + "/roasted-weight", weight)).toEqual(weighed);
    expect((await call("PUT", uri + "/roasted-weight", { ...weight, requestId: "stale" })).status).toBe(409);
    const fields = { ...fieldsOf(null), chargeGrams: 500, roastedGrams: 437, sourceKind: "BLANK", revision: 1 };
    const review = { mode: "PARTIAL", completeManualSheet: true, states: { chargeGrams: "CONFIRMED", roastedGrams: "COPIED" }, observations: [] };
    expect((await call("PUT", uri, { ...fields, review })).status).toBe(409);
    review.states.roastedGrams = "CONFIRMED";
    expect((await call("PUT", uri, { ...fields, review })).body).toMatchObject({
      measuredWeightLossPct: 12.6, evidence: { completeManualSheet: true },
    });
  });

  it("keeps the dry-end fallback reviewable, supports an explicit clear and reports percentages once", async () => {
    const { lot, roaster } = await setUp();
    const draft = (await call<RoastRecord>("POST", path, { ...quickOf(lot, roaster, null), chargeGrams: 500 })).body;
    const uri = `${path}/${draft.id}`;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(directory, "roast-log.sqlite"));
    db.prepare("UPDATE roast_core SET execution_json = NULL, roasted_out_grams = 437 WHERE roast_id = ?").run(draft.id);
    db.prepare(`INSERT INTO roast_events (id, roast_id, milestone, at_seconds, recorded_at, capture_source,
      initial_capture_source, observations_json) VALUES ('old', ?, 'DRY_END', 271, '2026-12-12T12:00:00Z',
      'ENTERED_AFTERWARD', 'ENTERED_AFTERWARD', '[]')`).run(draft.id);
    expect((await call("GET", uri)).body).toMatchObject({
      dryEndSeconds: 271, evidence: null, roastedGrams: 437, measuredWeightLossPct: null,
    });
    db.prepare("UPDATE roast_core SET dry_end_seconds = 273 WHERE roast_id = ?").run(draft.id);
    expect((await call("GET", uri)).body).toMatchObject({ dryEndSeconds: 273, dryEndConflict: true });
    db.close();
    const result = await call<RoastRecord>("PUT", uri, {
      ...fieldsOf(null), sourceKind: "BLANK", rows: [], chargeGrams: 500, roastedGrams: 437,
      dryEndSeconds: null, firstCrackSeconds: 448, dropSeconds: 535, firstCrackTempC: 201, dropTempC: 201,
      review: { mode: "UNKNOWN", states: {}, observations: [] }, revision: 0,
    });
    expect(result.body).toMatchObject({ dryEndSeconds: null, measuredWeightLossPct: null, evidence: { dryEndCleared: true } });
    expect((await call("GET", uri)).body).toMatchObject({ dryEndSeconds: null, dryEndConflict: false });
  });

  it("requires a real change for changed coverage and preserves multiple exceptions", async () => {
    const { plan, create } = await setupPlan();
    const draft = (await call<RoastRecord>("POST", path, create)).body;
    const uri = `${path}/${draft.id}`;
    const fields = { ...fieldsOf(plan), revision: 0, review: { mode: "CHANGED", observations: [], states: {} } };
    expect((await call("PUT", uri, { ...fields, rows: [] })).status).toBe(409);
    expect((await call("PUT", uri, { ...fields, review: { ...fields.review, mode: "FOLLOWED" } })).status).toBe(409);
    const changed = (await call<RoastRecord>("PUT", uri, fields)).body;
    expect(changed).toMatchObject({ rows: fields.rows, evidence: { mode: "CHANGED" } });
    expect((await call("PUT", uri, { ...fields, revision: changed.revision, review: { ...fields.review, mode: "UNKNOWN" } })).body)
      .toMatchObject({ rows: fields.rows, evidence: { mode: "UNKNOWN" } });
  });
});

describe("typed plans and explicit slot identity", () => {
  it("freezes the reviewed context, validates controls on the API and rejects a recreated slot", async () => {
    const { lot } = await setUp();
    const m = (await call<Roaster[]>("GET", "/api/roasters")).body.find(r => r.name === "Kaleido M10")!;
    const path = `/api/roasters/${m.id}`;
    const size = path + "/sizes/833";
    const createSize = () => call<Roaster>("PUT", size, { chargeC: null, rows: null });
    const slotId = (await createSize()).body.sizes.find(s => s.grams === 833)!.slotId!;
    const machine = (await call<Roaster>("PUT", path + "/controls", {
      controls: m.controls.map((c, i) => i === 2 ? { ...c, step: 5, allowed: [60, 70], unit: "level" } : c),
      btProbe: "bead", verified: true, configRevision: m.configRevision,
    })).body;
    const [heat, air, drum] = machine.controls;
    const settings = { [heat!.id]: 70, [air!.id]: 40, [drum!.id]: 60 };
    const rows: RunSheetRow[] = [
      { id: "first", time: { kind: "CHARGE" }, stage: "Charge", settings, watchFor: "" },
      { id: "bt", time: { kind: "BT", c: 168, probe: "bead" }, settings: { [heat!.id]: 60 }, watchFor: "Cue", stage: "" },
      { id: "end", time: { kind: "FC", seconds: 64 }, settings: {}, stage: "Drop", watchFor: "", targetC: 207 },
    ];
    const sheet = { version: 2, slotId, configRevision: machine.configRevision, maxDropC: 208,
      checkpoints: { pattern: "0358", startC: 165, endC: 180 },
      objective: { key: "brazil", label: "Mature Brazil" }, experimental: true, notes: "7.5 per 30 s\n<keep this text>" };
    const fields = { ...planOf(lot, machine), grams: 833, rows, sheet };
    const badGrid = { ...sheet, checkpoints: { ...sheet.checkpoints, endC: 164 } };
    expect((await call("POST", "/api/plans", { ...fields, sheet: badGrid })).status).toBe(400);
    const invalid = await call("POST", "/api/plans", { ...fields, rows: [
      { ...rows[0], settings: { ...settings, [drum!.id]: 65 } }, ...rows.slice(1),
    ] });
    expect(invalid.status).toBe(409);
    const saved = (await call<Plan>("POST", "/api/plans", fields)).body;
    expect(saved).toMatchObject({ sheet: { ...sheet, nominalGrams: 833 }, rows });
    const changed = { ...sheet, notes: "Revised\nnotes" };
    const edited = (await call<Plan>("PUT", `/api/plans/${saved.id}`, { ...fields, revision: saved.revision, sheet: changed })).body;
    expect(edited).toMatchObject({ revision: 1, sheet: changed });
    const alignment = { pattern: "0358" as const, startC: 165, endC: 180 };
    const vector = plannedCheckpoints(edited, alignment)!;
    const alternative = { ...edited, sheet: { ...edited.sheet!, checkpoints: { ...alignment, pattern: "5-058" as const } } };
    expect(plannedCheckpoints(alternative, alignment)).toEqual(vector);
    expect(plannedCheckpoints(edited)!.checkpoints.map(c => c.btC)).toEqual([168]);
    expect(vector.checkpoints.map(c => c.btC)).toEqual([165, 168, 170, 173, 175, 178, 180]);
    expect(vector.checkpoints[5]).toMatchObject({ btC: 178, stepId: null });
    expect(vector.checkpoints[5]!.controls[0]).toMatchObject({ state: "HOLD", value: 60, sourceStepId: "bt" });
    expect(vector.checkpoints[1]!.controls[0]).toMatchObject({ state: "SET", value: 60 });
    expect(vector).toMatchObject({ planRevision: 1, slotId, intendedGrams: 833 });
    expect(edited.rows).toEqual(rows);
    const draft = (await call<RoastRecord>("POST", "/api/roast-records", {
      ...quickOf(lot, machine, edited), chargeGrams: 833.3, confirmWeightDifference: true,
    })).body;
    expect(draft).toMatchObject({ chargeGrams: 833.3, intendedGrams: 833, rows: [], sourceRows: rows, sheet: changed });
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBeCloseTo(9166.7);
    const actual = rows.map((row, i) => i === 1
      ? { ...row, time: { ...row.time, c: 170 }, settings: { [heat!.id]: 55 }, why: "Adjusted on the machine" }
      : { ...row, why: "" });
    const finished = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
      ...fieldsOf(edited), chargeGrams: 833.3, roastedGrams: 728, chargeC: 201, rows: actual, revision: draft.revision,
      review: { mode: "CHANGED", states: {}, observations: [] },
    });
    expect(finished.body).toMatchObject({ rows: actual, sourceRows: rows, evidence: { mode: "CHANGED" } });
    expect(observedCheckpoints(finished.body).observations).toEqual([]);
    expect(plannedCheckpoints((await call<Plan>("GET", `/api/plans/${edited.id}`)).body, alignment)).toEqual(vector);
    expect((await call("GET", `/api/plans/${edited.id}`)).body).toMatchObject({ rows, sheet: changed });
    await call("DELETE", size);
    const replacement = (await createSize()).body.sizes.find(s => s.grams === 833)!;
    expect(replacement.slotId).not.toBe(slotId);
    expect((await call("POST", "/api/plans", fields)).status).toBe(409);
    expect((await call("GET", `/api/roast-records/${draft.id}`)).body).toMatchObject({ sheet: changed, sourceRows: rows });
    const loose = await call<RoastRecord>("POST", "/api/roast-records", { ...quickOf(lot, machine, null), chargeGrams: 627 });
    expect(loose.body.intendedGrams).toBeNull();
    expect(loose.body.sheet?.slotId).toBeFalsy();
  });
});

const setUpTable = async () => {
  const { lot } = await setUp();
  const m = (await call<Roaster[]>("GET", "/api/roasters")).body.find(r => r.name === "Kaleido M10")!;
  const machine = (await call<Roaster>("PUT", `/api/roasters/${m.id}/controls`, {
    controls: m.controls, btProbe: "BT", verified: true, configRevision: m.configRevision,
  })).body;
  const [heat, air, drum] = machine.controls.map(c => c.id);
  const table: RunSheetRow[] = [
    { id: "charge", time: { kind: "CHARGE" }, stage: "Charge", watchFor: "", settings: { [heat!]: 75, [air!]: 30, [drum!]: 70 } },
    { id: "160", time: { kind: "BT", probe: "BT", c: 160 }, stage: "Drying", watchFor: "", settings: { [heat!]: 65, [air!]: null, [drum!]: null } },
    { id: "drop", time: { kind: "BT", probe: "BT", c: 207 }, stage: "Drop", watchFor: "", milestone: "DROP", settings: { [heat!]: null, [air!]: null, [drum!]: null } },
  ];
  const roaster = (await call<Roaster>("PUT", `/api/roasters/${m.id}/sizes/833`, { chargeC: 202, rows: table })).body;
  const slot = roaster.sizes.find(s => s.grams === 833)!;
  const create = (requestId: string, extra: Partial<CreateRoastRecordRequest> = {}): CreateRoastRecordRequest => ({
    ...quickOf(lot, roaster, null), chargeGrams: 833, requestId, followed: "TABLE",
    table: { slotId: slot.slotId!, tableRevision: slot.revision!, configRevision: roaster.configRevision! }, ...extra,
  });
  return { lot, roaster, slot, table, heat: heat!, create };
};

describe("recording from the roaster's table", () => {
  const path = "/api/roast-records";

  it("copies the table into a plan locked to each batch, so repeat batches compare with no extra input", async () => {
    const { lot, table, slot, create } = await setUpTable();
    const batches = [];
    for (const requestId of ["b1", "b2", "b3"]) batches.push((await call<RoastRecord>("POST", path, create(requestId))).body);
    expect(new Set(batches.map(b => b.planId)).size).toBe(3);
    expect(batches[0]).toMatchObject({
      draft: true, chargeGrams: 833, intendedGrams: 833, sourceKind: "PLAN", sourceRows: table, rows: table.map(r => ({ ...r, why: "" })),
      sheet: { slotId: slot.slotId, tableRevision: 0 }, evidence: { mode: "FOLLOWED", plannedChargeC: 202, planRevision: 0 },
    });
    const plan = (await call<Plan>("GET", `/api/plans/${batches[0]!.planId}`)).body;
    expect(plan).toMatchObject({ origin: "GENERATED", roastId: batches[0]!.id, grams: 833, chargeC: 202, rows: table });
    expect((await call<{ plans: Plan[] }>("GET", "/api/plans")).body.plans).toEqual([]);
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).body.stockGrams).toBe(10000 - 3 * 833);

    const finished: RoastRecord[] = [];
    for (const batch of batches) finished.push((await call<RoastRecord>("PUT", `${path}/${batch.id}`, {
      ...fieldsOf(null), chargeGrams: 833, roastedGrams: 720, chargeC: 202, sourceRows: table, rows: [], revision: batch.revision,
      review: { mode: "FOLLOWED", states: { roastedGrams: "CONFIRMED" }, observations: [] },
    })).body);
    expect(repeats(finished).map(r => r.id)).toEqual(batches.map(b => b.id));
    expect(finished[0]!.measuredWeightLossPct).toBeCloseTo(13.6, 1);
  });

  it("keeps the changes said at record time, and leaves an unsure batch for the end of the day", async () => {
    const { table, heat, create } = await setUpTable();
    const changed = table.map(r => ({ ...r, why: "", ...(r.id === "160" ? { settings: { ...r.settings, [heat]: 60 } } : {}) }));
    const withChange = (await call<RoastRecord>("POST", path, create("c1", { followed: "CHANGED", rows: changed }))).body;
    expect(withChange).toMatchObject({ rows: changed, sourceRows: table, evidence: { mode: "CHANGED" } });
    const noChange = await call("POST", path, create("c2", { followed: "CHANGED", rows: table.map(r => ({ ...r, why: "" })) }));
    expect(noChange.status).toBe(409);
    const unsure = (await call<RoastRecord>("POST", path, create("c3", { followed: "UNSURE", roastedGrams: 721 }))).body;
    expect(unsure).toMatchObject({ rows: [], roastedGrams: 721, evidence: { mode: "UNKNOWN", reviewedAt: null, states: { roastedGrams: "CONFIRMED" } } });
  });

  it("refuses a table or roaster that changed since the page loaded, and replays a lost response", async () => {
    const { roaster, table, create } = await setUpTable();
    const first = await call<RoastRecord>("POST", path, create("r1"));
    expect(await call("POST", path, create("r1"))).toEqual(first);
    await call("PUT", `/api/roasters/${roaster.id}/sizes/833`, { revision: 0, chargeC: 200, rows: table });
    expect((await call("POST", path, create("r2"))).status).toBe(409);
    const fresh = (await call<Roaster>("GET", `/api/roasters/${roaster.id}`)).body.sizes.find(s => s.grams === 833)!;
    await call("PUT", `/api/roasters/${roaster.id}/controls`, { controls: roaster.controls, btProbe: "BT", verified: true, configRevision: roaster.configRevision });
    expect((await call("POST", path, create("r3", { table: { slotId: fresh.slotId!, tableRevision: 1, configRevision: roaster.configRevision! } }))).status).toBe(409);
    expect((await call("POST", path, create("r4", { planId: "plan-x" }))).status).toBe(409);
  });

  it("records from the coffee's saved profile, and names it on the roast", async () => {
    const { roaster, table, heat, create } = await setUpTable();
    const changed = table.map(r => ({ ...r, why: "", ...(r.id === "160" ? { settings: { ...r.settings, [heat]: 60 } } : {}) }));
    const source = (await call<RoastRecord>("POST", path, create("p1", { followed: "CHANGED", rows: changed }))).body;
    await call("PUT", `${path}/${source.id}/profile`, { name: "V4.3" });
    const { table: _table, ...fromProfile } = create("p2", { profile: { roastId: source.id } });
    const roast = (await call<RoastRecord>("POST", path, fromProfile)).body;
    const steps = changed.map(({ why: _why, ...r }) => r);
    expect(roast).toMatchObject({ planName: "V4.3", sourceRows: steps, evidence: { mode: "FOLLOWED", plannedChargeC: 202 } });
    expect((await call<Plan>("GET", `/api/plans/${roast.planId}`)).body).toMatchObject({
      origin: "GENERATED", sourceKind: "PROFILE", sourceRoastId: source.id, name: "V4.3", rows: steps, roastId: roast.id,
    });
    const listed = (await call<{ roasts: RoastRecord[] }>("GET", `${path}?drafts=1`)).body.roasts.find(r => r.id === roast.id);
    expect(listed?.planName).toBe("V4.3");
    expect((await call<RoastRecord>("GET", `${path}/${source.id}`)).body.planName).toBeNull();

    expect((await call("POST", path, create("p3", { profile: { roastId: source.id } }))).status).toBe(409);
    expect((await call("POST", path, { ...fromProfile, requestId: "p4", profile: { roastId: "roast-x" } })).status).toBe(409);
    expect((await call("POST", path, { ...fromProfile, requestId: "p5", roasterId: roaster.id + "-x" })).status).not.toBe(201);
  });

  it("names the profile an older roast ran, over the plan's name", async () => {
    const { create } = await setUpTable();
    const roast = (await call<RoastRecord>("POST", path, create("n1"))).body;
    expect((await call<RoastRecord>("PUT", `${path}/${roast.id}/profile-name`, { name: " V4.2 " })).body.planName).toBe("V4.2");
    expect((await call<RoastRecord>("GET", `${path}/${roast.id}`)).body.planName).toBe("V4.2");
    expect((await call<RoastRecord>("PUT", `${path}/${roast.id}/profile-name`, { name: "" })).body.planName).toBeNull();
    expect((await call("PUT", `${path}/${roast.id}/profile-name`, { name: "x".repeat(41) })).status).toBe(400);
  });

  it("deletes the copied plan with its roast", async () => {
    const { create } = await setUpTable();
    const roast = (await call<RoastRecord>("POST", path, create("d1"))).body;
    expect((await app.handle(new Request(`http://local${path}/${roast.id}`, { method: "DELETE" }))).status).toBe(204);
    expect((await call("GET", `/api/plans/${roast.planId}`)).status).toBe(404);
  });
});

describe("linking an older roast to the steps it ran", () => {
  const path = "/api/roast-records";
  const older = async () => {
    const { lot, roaster, slot, table } = await setUpTable();
    const make = async () => {
      const draft = (await call<RoastRecord>("POST", path, { ...quickOf(lot, roaster, null), chargeGrams: 833 })).body;
      return (await call<RoastRecord>("PUT", `${path}/${draft.id}`, {
        ...fieldsOf(null), chargeGrams: 833, roastedGrams: 720, chargeC: 202, sourceKind: "BLANK", sourceRows: [],
        rows: table.map(r => ({ ...r, why: "" })), revision: draft.revision,
        review: { mode: "PARTIAL", states: { chargeGrams: "CONFIRMED", roastedGrams: "CONFIRMED" }, observations: [] },
      })).body;
    };
    return { lot, roaster, slot, table, make };
  };
  const link = (roast: RoastRecord, slotId: string, extra: object = {}) =>
    call<RoastRecord>("PUT", `${path}/${roast.id}/link-steps`, { slotId, plannedChargeC: 202, revision: roast.revision ?? 0, ...extra });

  it("makes two older roasts of the same steps comparable", async () => {
    const { slot, table, make } = await older();
    const [a, b] = [await make(), await make()];
    expect(repeats([a, b])).toEqual([]);
    const linked = [(await link(a, slot.slotId!)).body, (await link(b, slot.slotId!)).body];
    expect(linked[0]).toMatchObject({
      sourceKind: "PLAN", sourceRows: table, rows: table.map(r => ({ ...r, why: "" })), roastedGrams: 720, notes: a.notes,
      sheet: { slotId: slot.slotId }, evidence: { mode: "FOLLOWED", plannedChargeC: 202, planRevision: 0, states: { roastedGrams: "CONFIRMED" } },
    });
    expect(repeats(linked).map(r => r.id)).toEqual([a.id, b.id]);
    expect((await call<Plan>("GET", `/api/plans/${linked[0]!.planId}`)).body).toMatchObject({ origin: "GENERATED", roastId: a.id, rows: table });
    expect((await call<{ plans: Plan[] }>("GET", "/api/plans")).body.plans).toEqual([]);
  });

  it("refuses a roast that already has steps, a draft, a stale revision and another roaster's size", async () => {
    const { lot, roaster, slot, make } = await older();
    const a = await make();
    expect((await link(a, slot.slotId!, { revision: a.revision! + 1 })).status).toBe(409);
    expect((await link(a, "no-such-size")).status).toBe(409);
    const done = (await link(a, slot.slotId!)).body;
    expect((await link(done, slot.slotId!)).status).toBe(409);
    const draft = (await call<RoastRecord>("POST", path, { ...quickOf(lot, roaster, null), requestId: "link-draft" })).body;
    expect(draft.draft).toBe(true);
    expect((await link(draft, slot.slotId!)).status).toBe(409);
  });
});

describe("roasted weight", () => {
  const path = "/api/roast-records";
  const draftOf = async () => {
    const { lot, roaster } = await setUp();
    return (await call<RoastRecord>("POST", path, quickOf(lot, roaster, null))).body;
  };
  const finish = (roast: RoastRecord, extra: Partial<SaveRoastRecordRequest> = {}) => call<RoastRecord>("PUT", `${path}/${roast.id}`, {
    ...fieldsOf(null), sourceKind: "BLANK", rows: [], roastedGrams: null, revision: roast.revision, ...extra,
  });

  it("finishes a roast only with a weight or with no weight taken said on purpose", async () => {
    const draft = await draftOf();
    expect((await finish(draft)).status).toBe(409);
    expect((await call<RoastRecord>("GET", `${path}/${draft.id}`)).body.draft).toBe(true);
    const finished = (await finish(draft, { weightNotTaken: true })).body;
    expect(finished).toMatchObject({ draft: false, roastedGrams: null, weightNotTaken: true });
    const weighed = (await call<RoastRecord>("PUT", `${path}/${draft.id}/roasted-weight`, { roastedGrams: 860, revision: finished.revision })).body;
    expect(weighed).toMatchObject({ roastedGrams: 860, weightNotTaken: false });
  });

  it("keeps a finished roast's weight unless it is marked as not taken", async () => {
    const draft = await draftOf();
    const finished = (await finish(draft, { roastedGrams: 860 })).body;
    const weight = `${path}/${draft.id}/roasted-weight`;
    expect((await call("PUT", weight, { roastedGrams: null, revision: finished.revision })).status).toBe(409);
    expect((await finish(finished, { roastedGrams: null })).status).toBe(409);
    expect((await call("PUT", weight, { roastedGrams: 860, notTaken: true, revision: finished.revision })).status).toBe(400);
    const cleared = (await call<RoastRecord>("PUT", weight, { roastedGrams: null, notTaken: true, revision: finished.revision })).body;
    expect(cleared).toMatchObject({ roastedGrams: null, weightNotTaken: true });
  });

  it("marks a draft as not weighed while it is still pending, and cups only finished roasts", async () => {
    const draft = await draftOf();
    const marked = (await call<RoastRecord>("PUT", `${path}/${draft.id}/roasted-weight`, { roastedGrams: null, notTaken: true })).body;
    expect(marked).toMatchObject({ draft: true, weightNotTaken: true });
    expect((await call("PUT", `${path}/${draft.id}/cupping`, cuppingOf())).status).toBe(409);
    expect((await call<RoastRecord>("GET", `${path}/${draft.id}`)).body.draft).toBe(true);
  });
});

describe("skipping cupping and server-side cupping drafts", () => {
  const path = "/api/roast-records";

  it("sets skipCupping on create, toggles via cupping-queue with revision checks, and clears on cupping", async () => {
    const { lot, roaster } = await setUp();
    const created = (await call<RoastRecord>("POST", path, { ...quickOf(lot, roaster, null), skipCupping: true })).body;
    expect(created.skipCupping).toBe(true);
    const finished = (await call<RoastRecord>("PUT", `${path}/${created.id}`, {
      ...fieldsOf(null), sourceKind: "BLANK", rows: [], revision: created.revision,
    })).body;
    expect(finished.skipCupping).toBe(true);

    // Stale revision is rejected.
    expect((await call("PUT", `${path}/${finished.id}/cupping-queue`, { skipCupping: false, revision: (finished.revision ?? 0) + 1 })).status).toBe(409);

    const restored = (await call<RoastRecord>("PUT", `${path}/${finished.id}/cupping-queue`, { skipCupping: false, revision: finished.revision ?? 0 })).body;
    expect(restored.skipCupping).toBe(false);

    const skippedAgain = (await call<RoastRecord>("PUT", `${path}/${finished.id}/cupping-queue`, { skipCupping: true, revision: restored.revision ?? 0 })).body;
    expect(skippedAgain.skipCupping).toBe(true);

    // Cupping a skipped roast clears skipCupping automatically.
    const cupped = (await call<RoastRecord>("PUT", `${path}/${finished.id}/cupping`, cuppingOf())).body;
    expect(cupped.skipCupping).toBe(false);
    expect(cupped.cupping?.score).toBe(87);
  });

  it("stores, lists, clears, and auto-clears server-side cupping drafts", async () => {
    const { lot, roaster } = await setUp();
    const pending = (await call<RoastRecord>("POST", path, quickOf(lot, roaster, null))).body;
    const partialDraft = {
      cuppedOn: "2026-12-17", cups: 1 as const,
      attributes: { fragrance: 8, aroma: 7, flavour: null, aftertaste: null, acidity: null, sweetness: null, mouthfeel: null, overall: null },
      nonUniform: 0, defective: 0, aroma: [{ word: "jasmine", family: "Floral", group: "Floral" }], flavour: [],
      fragranceIntensity: 11, aromaIntensity: null, flavourIntensity: null, aftertasteIntensity: null, mouthfeelIntensity: null,
      acidity: null, acidityWords: "", sweetness: null, sweetnessWords: "", mainTastes: [], mouthfeel: [],
      verdict: "LIGHT" as const, overallImpression: "Floral dry fragrance.", nextRoast: "", agtron: { bean: "68", ground: "" },
    };

    // Unfinished roasts cannot hold cupping drafts.
    expect((await call("PUT", `${path}/${pending.id}/cupping-draft`, partialDraft)).status).toBe(409);

    const roast = (await call<RoastRecord>("PUT", `${path}/${pending.id}`, {
      ...fieldsOf(null), sourceKind: "BLANK", rows: [], revision: pending.revision,
    })).body;

    const savedDraft = await call<RoastRecord>("PUT", `${path}/${roast.id}/cupping-draft`, partialDraft);
    expect(savedDraft.status).toBe(200);
    expect(savedDraft.body.cuppingDraft).toMatchObject({ ...partialDraft, updatedAt: expect.any(String) });
    expect(savedDraft.body.cuppingDraftSummary).toMatchObject({ scoredCount: 2, updatedAt: expect.any(String) });

    // Summary list exposes draft progress without needing full record fetches.
    const listed = (await call<{ roasts: RoastRecord[] }>("GET", path)).body.roasts;
    expect(listed.find((r) => r.id === roast.id)?.cuppingDraftSummary).toMatchObject({ scoredCount: 2 });

    // Deleting the draft clears both record and summary.
    const cleared = await call<RoastRecord>("DELETE", `${path}/${roast.id}/cupping-draft`);
    expect(cleared.status).toBe(200);
    expect(cleared.body.cuppingDraft).toBeNull();
    expect(cleared.body.cuppingDraftSummary).toBeNull();

    // Saving a final cupping also clears any stored draft.
    await call("PUT", `${path}/${roast.id}/cupping-draft`, partialDraft);
    const cupped = (await call<RoastRecord>("PUT", `${path}/${roast.id}/cupping`, cuppingOf())).body;
    expect(cupped.cuppingDraft).toBeNull();
    expect(cupped.cuppingDraftSummary).toBeNull();
  });
});
