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

const call = async (method: string, path: string, body?: unknown) => {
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
  it("lists the active machines, the Kaleido M10 seeded from its verified controls and profile sizes", async () => {
    const { status, body } = await call("GET", "/api/roasters");
    expect(status).toBe(200);
    expect((body as Roaster[]).map((r) => r.name)).toEqual(["Kaleido M10", "Kaleido M2"]);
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
    expect(saved.sizes.find((s) => s.grams === 750)).toEqual({ slotId: expect.any(String), grams: 750, chargeC: 210, rows: [ROW] });
    const removed = (await call("DELETE", `/api/roasters/${roaster.id}/sizes/750`)).body as Roaster;
    expect(removed.sizes.map((s) => s.grams)).not.toContain(750);
  });

  it("takes a size to the hundredth of a gram", async () => {
    const roaster = await m10();
    const saved = (await call("PUT", `/api/roasters/${roaster.id}/sizes/833.33`, { chargeC: 205, rows: [ROW] })).body as Roaster;
    expect(saved.sizes.find((s) => s.grams === 833.33)).toEqual({ slotId: expect.any(String), grams: 833.33, chargeC: 205, rows: [ROW] });
    const removed = (await call("DELETE", `/api/roasters/${roaster.id}/sizes/833.33`)).body as Roaster;
    expect(removed.sizes.map((s) => s.grams)).not.toContain(833.33);
  });

  it("creates a roaster with nothing seeded, and refuses a duplicate name", async () => {
    const created = await call("POST", "/api/roasters", { name: "Bullet R2" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: "Bullet R2", controls: [], sizes: [] });
    expect((await call("POST", "/api/roasters", { name: "bullet r2" })).status).toBe(409);
  });

  it("answers 404 for a roaster that does not exist", async () => {
    expect((await call("GET", "/api/roasters/nope")).status).toBe(404);
  });
});
