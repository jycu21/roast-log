import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRoastLogApp, type RoastLogApp } from "../app";
import type { Lot, LotFields } from "../../src/shared/api/contracts";

let directory: string;
let app: RoastLogApp;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "lots-"));
  app = createRoastLogApp({ dataDir: directory });
});

afterEach(() => {
  app.close();
  rmSync(directory, { recursive: true, force: true });
});

const call = async (method: string, path: string, body?: unknown) => {
  const response = await app.handle(new Request(`http://local${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  }));
  return { status: response.status, body: (await response.json()) as never };
};

const INZOVU: LotFields = {
  name: "Rwanda Inzovu Peaberry",
  shortName: "Inzovu PB",
  origin: "Rwanda",
  region: null,
  variety: null,
  altitudeMinM: 1700,
  altitudeMaxM: 1900,
  supplier: null,
  cropYear: "2025/26",
  receivedDate: "2026-12-02",
  process: "Washed",
  receivedGrams: 10000,
  densityGramsPerLitre: null,
  moisturePct: null,
};

/** A roast that charged `grams` from the lot, written the way roast creation writes it. */
const charge = (lotId: string, roastId: string, grams: number) => {
  const db = new DatabaseSync(app.paths.databasePath);
  db.exec(`INSERT INTO roasts (id, status) VALUES ('${roastId}', 'DRAFT')`);
  db.prepare(`INSERT INTO roast_core (roast_id, batch, roast_date, green_lot_id, source_classification,
    plan_snapshot_json, created_at, green_in_grams) VALUES (?, ?, '2026-12-03', ?, 'REAL_ARTIFACT', '{}', '2026-12-03', ?)`)
    .run(roastId, roastId, lotId, grams);
  db.close();
};

describe("/api/green-lots", () => {
  it("creates a lot with every field and reads it back with its stock", async () => {
    const created = await call("POST", "/api/green-lots", INZOVU);
    expect(created.status).toBe(201);
    const lot = created.body as Lot;
    expect(lot).toMatchObject({ ...INZOVU, stockGrams: 10000 });
    expect((await call("GET", `/api/green-lots/${lot.id}`)).body).toEqual(lot);
  });

  it("counts stock down by each charge roasted from the lot", async () => {
    const lot = (await call("POST", "/api/green-lots", INZOVU)).body as Lot;
    charge(lot.id, "r1", 1000);
    charge(lot.id, "r2", 800);
    expect(((await call("GET", `/api/green-lots/${lot.id}`)).body as Lot).stockGrams).toBe(8200);
  });

  it("leaves stock unknown when green weight is not tracked", async () => {
    const lot = (await call("POST", "/api/green-lots", { ...INZOVU, receivedGrams: null })).body as Lot;
    expect(lot.stockGrams).toBeNull();
  });

  it("stores blank text as nothing", async () => {
    const lot = (await call("POST", "/api/green-lots", { ...INZOVU, region: "  ", supplier: "" })).body as Lot;
    expect(lot.region).toBeNull();
    expect(lot.supplier).toBeNull();
  });

  it("lists lots newest first with the known processes", async () => {
    await call("POST", "/api/green-lots", INZOVU);
    await call("POST", "/api/green-lots", { ...INZOVU, name: "Kenya Gatomboya", process: "Washed anaerobic" });
    const { body } = await call("GET", "/api/green-lots");
    const list = body as { lots: Lot[]; processes: string[] };
    expect(list.lots.map((l) => l.name)).toEqual(["Kenya Gatomboya", "Rwanda Inzovu Peaberry"]);
    expect(list.processes).toEqual(["Anaerobic", "Honey", "Natural", "Washed", "Washed anaerobic"]);
  });

  it("edits a lot, and refuses a name another lot has", async () => {
    const lot = (await call("POST", "/api/green-lots", INZOVU)).body as Lot;
    await call("POST", "/api/green-lots", { ...INZOVU, name: "Kenya Gatomboya" });
    const saved = await call("PUT", `/api/green-lots/${lot.id}`, { ...INZOVU, moisturePct: 10.8 });
    expect((saved.body as Lot).moisturePct).toBe(10.8);
    expect((await call("PUT", `/api/green-lots/${lot.id}`, { ...INZOVU, name: "kenya gatomboya" })).status).toBe(409);
  });

  it("refuses an altitude range upside down", async () => {
    expect((await call("POST", "/api/green-lots", { ...INZOVU, altitudeMinM: 2000, altitudeMaxM: 1500 })).status).toBe(400);
  });

  it("backfills received weight so a lot made before tracking keeps its stock", async () => {
    app.close();
    const db = new DatabaseSync(join(directory, "roast-log.sqlite"));
    db.exec("ALTER TABLE green_lots DROP COLUMN received_grams");
    db.exec(`INSERT INTO green_lots (id, name, slug, remaining_grams) VALUES ('old', 'Old lot', 'old-lot', 4000)`);
    db.exec(`INSERT INTO roasts (id, status) VALUES ('r', 'DRAFT')`);
    db.exec(`INSERT INTO roast_core (roast_id, batch, roast_date, green_lot_id, source_classification,
      plan_snapshot_json, created_at, green_in_grams) VALUES ('r', 'r', '2026-12-01', 'old', 'REAL_ARTIFACT', '{}', '2026-12-01', 1000)`);
    db.close();
    app = createRoastLogApp({ dataDir: directory });
    const lot = (await call("GET", "/api/green-lots/old")).body as Lot;
    expect(lot).toMatchObject({ receivedGrams: 5000, stockGrams: 4000 });
  });
});
