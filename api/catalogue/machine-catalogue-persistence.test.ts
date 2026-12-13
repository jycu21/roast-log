import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { authoredStartingProfiles } from "../../src/entities/roast/batch-profile";
import { M10_CONFIG } from "../../src/entities/roast/machine";
import type { Machine } from "../../src/shared/api/contracts";
import { createRoastLogApp } from "../app";
import { SqliteCoreRoastRepository } from "../core/sqlite-roast-repository";
import { createCatalogueRestHandler } from "./rest";
import { SqliteProfileRepository } from "./sqlite-profile-repository";

/**
 * The catalogue is durable and the catalogue is editable, and those two facts
 * have to hold TOGETHER.
 *
 * The failure this file exists to catch is a quiet one: seeding runs on every
 * boot, so a machine you renamed or retired can come back as its authored self
 * the next time the process starts, with nothing on screen to say it happened.
 * The second one is worse — a rename that detaches a machine from the profiles
 * the planner resolves against, leaving a roaster that looks fine and cannot
 * plan.
 */

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

/** Boot the catalogue the way the app does: seed, then serve. */
const boot = (path: string) => {
  const core = new SqliteCoreRoastRepository(path);
  const profiles = new SqliteProfileRepository(path);
  core.putMachine({ id: "machine-m10", name: M10_CONFIG.name, active: true });
  profiles.seed(authoredStartingProfiles(M10_CONFIG));
  return {
    core,
    profiles,
    handle: createCatalogueRestHandler(core, profiles),
    close: () => {
      profiles.close();
      core.close();
    },
  };
};

const call = async (
  handle: (request: Request) => Promise<Response>,
  method: string,
  path: string,
  requestBody?: unknown,
) => {
  const response = await handle(new Request(`http://local.test${path}`, {
    method,
    ...(requestBody === undefined ? {} : {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(requestBody),
    }),
  }));
  return { response, body: await response.json() as unknown };
};

const machines = async (handle: (request: Request) => Promise<Response>) =>
  (await call(handle, "GET", "/api/machines")).body as Machine[];

const temporary = () => {
  const directory = mkdtempSync(join(tmpdir(), "machine-catalogue-"));
  directories.push(directory);
  return join(directory, "roast-log.sqlite");
};

describe("the machine catalogue survives a restart", () => {
  it("routes machine mutations through the real Node composition root", async () => {
    const directory = mkdtempSync(join(tmpdir(), "machine-catalogue-app-"));
    directories.push(directory);
    const app = createRoastLogApp({ dataDir: directory });
    const original = (await machines(app.handle)).find((m) => m.name === M10_CONFIG.name)!;

    const renamed = await call(app.handle, "PATCH", `/api/machines/${original.id}`, {
      name: "M10 · Node route proof",
    });
    expect(renamed.response.status).toBe(200);
    expect(renamed.body).toMatchObject({ id: original.id, name: "M10 · Node route proof" });
    expect((await call(app.handle, "DELETE", `/api/machines/${original.id}`)).response.status)
      .toBe(422);

    const added = await call(app.handle, "POST", "/api/machines", {
      name: "Node custom loaner",
      typeText: "Temporary drum",
    });
    expect(added.response.status).toBe(201);
    const custom = added.body as Machine;
    expect((await call(app.handle, "DELETE", `/api/machines/${custom.id}`)).response.status)
      .toBe(200);
    app.close();
  });

  it("keeps an added machine, and gives it no authored configuration", async () => {
    const path = temporary();
    let app = boot(path);

    const added = await call(app.handle, "POST", "/api/machines", {
      name: "Bullet R1",
      typeText: "Drum · induction",
    });
    expect(added.response.status).toBe(201);
    app.close();

    app = boot(path);
    const listed = (await machines(app.handle)).find((m) => m.name === "Bullet R1");
    expect(listed?.legacyTypeText).toBe("Drum · induction");
    // It logs roasts and it does not plan. Inventing capacity or traits for it
    // would be the app asserting something nobody measured.
    expect(listed?.firstRoastHeuristicId).toBeNull();
    expect(listed?.nominalCapacityMaxG).toBe(0);
    app.close();
  });

  it("does not let seeding undo a rename or a retirement", async () => {
    const path = temporary();
    let app = boot(path);
    const original = (await machines(app.handle))[0]!;

    await call(app.handle, "PATCH", `/api/machines/${original.id}`, {
      name: "M10 · workshop",
      active: false,
    });
    app.close();

    // The reboot re-seeds the authored catalogue, exactly as the app does.
    app = boot(path);
    const after = (await machines(app.handle)).find((m) => m.id === original.id);
    expect(after?.name).toBe("M10 · workshop");
    expect(after?.active).toBe(false);
    // And the rename changed the label alone: the machine is still the one the
    // authored configuration describes, with the profiles it owns.
    expect(after?.firstRoastHeuristicId).toBe(original.firstRoastHeuristicId);
    expect(after?.controlChannels).toEqual(original.controlChannels);
    expect(after?.sensors).toEqual(original.sensors);
    expect(after?.heatingTraits).toEqual(original.heatingTraits);
    expect(after?.nominalCapacityMaxG).toBe(original.nominalCapacityMaxG);
    const profiles = (await call(
      app.handle, "GET", `/api/machines/${original.id}/profiles`,
    )).body as unknown[];
    expect(profiles.length).toBeGreaterThan(0);
    app.core.putLot({ id: "lot-rename", name: "Rename lot", remainingGrams: 2000 });
    const resolved = await call(app.handle, "POST", "/api/plans/resolve", {
      machineBatchProfileId: "Kaleido M10:800",
      greenLotId: "lot-rename",
      cupGoal: "OMNI",
    });
    expect(resolved.response.status).toBe(422);
    expect(resolved.body).toMatchObject({ error: { message: expect.stringContaining("Use Plan") } });
    app.close();
  });

  it("adds its columns to a machines table that predates them", async () => {
    const path = temporary();
    // The catalogue exactly as it was before it became editable. CREATE TABLE
    // IF NOT EXISTS does nothing to a table that already exists, so without the
    // ALTER step every read below would fail on a database anyone already has.
    const legacy = new DatabaseSync(path);
    legacy.exec(`CREATE TABLE machines (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      active INTEGER NOT NULL CHECK (active IN (0, 1)),
      last_used_at TEXT
    )`);
    legacy.exec(`INSERT INTO machines (id, name, active, last_used_at)
      VALUES ('machine-m10', '${M10_CONFIG.name}', 1, NULL)`);
    legacy.close();

    let app = boot(path);
    let listed = (await machines(app.handle)).find((m) => m.id === "machine-m10");
    // Backfilled, so the machine keeps the authored configuration it always had
    // rather than being read as one somebody added by hand.
    expect(listed?.name).toBe(M10_CONFIG.name);
    expect(listed?.firstRoastHeuristicId).toBe(M10_CONFIG.firstRoastHeuristicId);
    expect(listed?.heatingTraits.length).toBeGreaterThan(0);
    expect((await call(app.handle, "GET", "/api/machines/machine-m10/profiles")).body)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: "Kaleido M10:800" })]));
    await call(app.handle, "PATCH", "/api/machines/machine-m10", {
      name: "Legacy M10 renamed",
      active: false,
    });
    app.close();

    app = boot(path);
    listed = (await machines(app.handle)).find((m) => m.id === "machine-m10");
    expect(listed).toMatchObject({ name: "Legacy M10 renamed", active: false });
    expect(listed?.firstRoastHeuristicId).toBe(M10_CONFIG.firstRoastHeuristicId);
    expect((await call(app.handle, "GET", "/api/machines/machine-m10/profiles")).body)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: "Kaleido M10:800" })]));
    app.close();
  });

  it("refuses to delete an authored machine with durable profiles and calibration history", async () => {
    const path = temporary();
    const app = boot(path);
    const profileId = "Kaleido M10:800";
    const approved = await call(
      app.handle,
      "POST",
      `/api/profiles/${encodeURIComponent(profileId)}/calibrations`,
      {
        revision: 0,
        target: { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" },
        proposedValue: 95,
        evidenceReviewed: {
          measurement: "FIRST_CRACK_TEMP_C",
          n: 8,
          distinctLots: 3,
          values: [192, 193, 193, 194],
        },
      },
    );
    expect(approved.response.status).toBe(200);
    const profileBefore = app.profiles.byId(profileId);
    const calibrationsBefore = app.profiles.calibrationsFor(profileId);
    expect(profileBefore?.revision).toBe(1);
    expect(calibrationsBefore).toHaveLength(1);

    const refused = await call(app.handle, "DELETE", "/api/machines/machine-m10");
    expect(refused.response.status).toBe(422);
    expect(JSON.stringify(refused.body)).toMatch(/durable machine configuration/);
    expect((await machines(app.handle)).some((m) => m.id === "machine-m10")).toBe(true);
    expect(app.profiles.byId(profileId)).toEqual(profileBefore);
    expect(app.profiles.calibrationsFor(profileId)).toEqual(calibrationsBefore);
    app.close();
  });

  it("refuses to delete a machine a roast was logged on", async () => {
    const path = temporary();
    const app = boot(path);
    const added = await call(app.handle, "POST", "/api/machines", {
      name: "Custom used drum",
      typeText: null,
    });
    const machine = added.body as Machine;

    // One logged roast on it — no plan needed; what matters is that the roast
    // records this drum.
    app.core.putLot({ id: "lot-1", name: "Lot", remainingGrams: 5000 });
    app.core.create({
      greenLotId: "lot-1",
      newLotName: null,
      roasterId: machine.id,
      machineBatchProfileId: null,
      roastDate: "2026-08-28",
      greenInGrams: 1000,
      curvePhotoUrl: null,
      plan: null,
    });

    const refused = await call(app.handle, "DELETE", `/api/machines/${machine.id}`);
    expect(refused.response.status).toBe(422);
    expect(JSON.stringify(refused.body)).toMatch(/Retire it instead/);
    // Still there to be retired.
    expect((await machines(app.handle)).some((m) => m.id === machine.id)).toBe(true);
    app.close();
  });
});
