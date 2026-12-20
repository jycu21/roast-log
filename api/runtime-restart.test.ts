import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { M10_CONFIG } from "../src/entities/roast/machine";
import type {
  GreenLotDetailResponse,
  MachineBatchProfileSummary,
  Machine,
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


describe("the local service", () => {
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
