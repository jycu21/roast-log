import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRoastLogApp, type RoastLogApp } from "../app";
import type { Roaster } from "../../src/shared/api/contracts";

let directory: string;
let app: RoastLogApp;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "roasters-"));
  app = createRoastLogApp({ dataDir: directory });
});

afterEach(() => {
  app.close();
  rmSync(directory, { recursive: true, force: true });
});

const call = async <_T = never>(method: string, path: string, body?: unknown) => {
  const response = await app.handle(
    new Request(`http://local${path}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    }),
  );
  return { status: response.status, body: (await response.json()) as never };
};

const m10 = async (): Promise<Roaster> => {
  const { body } = await call("GET", "/api/roasters");
  return (body as Roaster[]).find((r) => r.name === "Kaleido M10")!;
};

const ROW = {
  id: "charge",
  time: { kind: "CLOCK", seconds: 0 },
  stage: "Charge",
  watchFor: "212 °C",
  settings: {},
};

describe("/api/roasters", () => {
  it("starts with only the Kaleido M10, seeded from its verified controls and profile sizes", async () => {
    const { status, body } = await call("GET", "/api/roasters");
    expect(status).toBe(200);
    expect((body as Roaster[]).map((r) => r.name)).toEqual(["Kaleido M10"]);
    const roaster = await m10();
    expect(roaster.controls.map((c) => [c.name, c.unit, c.min, c.max, c.step])).toEqual([
      ["Heat", "%", 0, 100, 5],
      ["Air", "%", 0, 100, 5],
      ["Drum", "rpm", null, null, 10],
    ]);
    expect(roaster.sizes.map((s) => s.grams)).toEqual([1000, 900, 800, 700, 600, 500]);
    expect(roaster.sizes.every((s) => s.rows === null && s.chargeC === null)).toBe(true);
  });

  it("does not seed a machine again after its controls were removed on purpose", async () => {
    const roaster = await m10();
    await call("PUT", `/api/roasters/${roaster.id}/controls`, { controls: [] });
    app.close();
    app = createRoastLogApp({ dataDir: directory });
    expect((await m10()).controls).toEqual([]);
  });

  it("saves controls in order, keeping ids and giving new ones", async () => {
    const roaster = await m10();
    const [heat] = roaster.controls;
    const { body } = await call("PUT", `/api/roasters/${roaster.id}/controls`, {
      controls: [
        { id: null, name: "Fan", unit: "level", min: 0, max: 9, step: 1 },
        { ...heat, step: 10 },
      ],
    });
    const saved = body as Roaster;
    expect(saved.controls.map((c) => c.name)).toEqual(["Fan", "Heat"]);
    expect(saved.controls[1]).toEqual({ ...heat, step: 10 });
    expect(saved.controls[0]!.id).not.toBe(heat!.id);
  });

  it("refuses a control whose min is above its max", async () => {
    const roaster = await m10();
    const { status } = await call("PUT", `/api/roasters/${roaster.id}/controls`, {
      controls: [{ id: null, name: "Heat", unit: "%", min: 90, max: 10, step: 5 }],
    });
    expect(status).toBe(400);
  });

  it("adds a size, saves its sheet and charge, and removes it", async () => {
    const roaster = await m10();
    const added = (await call("PUT", `/api/roasters/${roaster.id}/sizes/750`, { chargeC: null, rows: null })).body as Roaster;
    expect(added.sizes.map((s) => s.grams)).toContain(750);
    const saved = (await call("PUT", `/api/roasters/${roaster.id}/sizes/750`, { chargeC: 210, rows: [ROW] })).body as Roaster;
    expect(saved.sizes.find((s) => s.grams === 750)).toEqual({ slotId: expect.any(String), revision: 1, grams: 750, chargeC: 210, rows: [ROW] });
    const removed = (await call("DELETE", `/api/roasters/${roaster.id}/sizes/750`)).body as Roaster;
    expect(removed.sizes.map((s) => s.grams)).not.toContain(750);
  });

  it("takes whole grams only for a batch size", async () => {
    const roaster = await m10();
    expect((await call("PUT", `/api/roasters/${roaster.id}/sizes/833.33`, { chargeC: 205, rows: [ROW] })).status).toBe(404);
    const saved = (await call("PUT", `/api/roasters/${roaster.id}/sizes/833`, { chargeC: 205, rows: [ROW] })).body as Roaster;
    expect(saved.sizes.find((s) => s.grams === 833)).toMatchObject({ grams: 833, chargeC: 205, revision: 0 });
  });

  it("counts each save of a table and refuses one started from an older table", async () => {
    const roaster = await m10();
    await call("PUT", `/api/roasters/${roaster.id}/sizes/833`, { chargeC: 205, rows: [ROW] });
    const saved = (await call("PUT", `/api/roasters/${roaster.id}/sizes/833`, { revision: 0, chargeC: 202, rows: [ROW] })).body as Roaster;
    expect(saved.sizes.find((s) => s.grams === 833)).toMatchObject({ chargeC: 202, revision: 1 });
    const stale = await call("PUT", `/api/roasters/${roaster.id}/sizes/833`, { revision: 0, chargeC: 200, rows: [ROW] });
    expect(stale.status).toBe(409);
    expect((await m10()).sizes.find((s) => s.grams === 833)).toMatchObject({ chargeC: 202, revision: 1 });
  });

  it("keeps one default batch size per roaster, and drops it with its size", async () => {
    const roaster = await m10();
    const added = (await call("PUT", `/api/roasters/${roaster.id}/sizes/833`, { chargeC: 202, rows: [ROW] })).body as Roaster;
    const slotId = added.sizes.find((s) => s.grams === 833)!.slotId!;
    expect(added.defaultSlotId).toBeNull();
    const set = (await call("PUT", `/api/roasters/${roaster.id}/default-size`, { slotId })).body as Roaster;
    expect(set.defaultSlotId).toBe(slotId);
    const other = (await call("POST", "/api/roasters", { name: "Bullet R2" })).body as Roaster;
    expect((await call("PUT", `/api/roasters/${other.id}/default-size`, { slotId })).status).toBe(409);
    await call("DELETE", `/api/roasters/${roaster.id}/sizes/833`);
    expect((await m10()).defaultSlotId).toBeNull();
  });

  it("creates a roaster with nothing seeded, and refuses a duplicate name", async () => {
    const created = await call("POST", "/api/roasters", { name: "Bullet R2" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: "Bullet R2", controls: [], sizes: [] });
    expect((await call("POST", "/api/roasters", { name: "bullet r2" })).status).toBe(409);
  });

  it("deletes a roaster added here that has no roasts or plans", async () => {
    const { body } = await call("POST", "/api/roasters", { name: "Bullet R2" });
    const id = (body as Roaster).id;
    const removed = await call("DELETE", `/api/roasters/${id}`);
    expect(removed).toEqual({ status: 200, body: { roasterId: id, deleted: true } });
    expect(((await call("GET", "/api/roasters")).body as Roaster[]).some((r) => r.id === id)).toBe(false);
    expect((await call("DELETE", `/api/roasters/${id}`)).status).toBe(404);
  });

  it("keeps a deleted built-in roaster's row for what names it, and frees its name", async () => {
    const roaster = await m10();
    expect((await call("DELETE", `/api/roasters/${roaster.id}`)).body).toEqual({ roasterId: roaster.id, deleted: false });
    expect(await m10()).toMatchObject({ retired: true, sizes: roaster.sizes });
    expect((await call("DELETE", `/api/roasters/${roaster.id}`)).status).toBe(404);
    const fresh = await call("POST", "/api/roasters", { name: "Kaleido M10" });
    expect(fresh.status).toBe(201);
    expect(fresh.body).toMatchObject({ retired: false, controls: [], sizes: [] });
    expect((fresh.body as Roaster).id).not.toBe(roaster.id);
  });

  it("answers 404 for a roaster that does not exist", async () => {
    expect((await call("GET", "/api/roasters/nope")).status).toBe(404);
  });
});
