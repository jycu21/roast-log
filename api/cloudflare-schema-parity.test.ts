import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createRoastLogApp } from "./app";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

/** Tables that exist only in D1, for its batch-level concurrency guards. */
const D1_ONLY_TABLES = ["atomic_guards", "roast_event_aggregate_revisions"];

const tables = (db: DatabaseSync) =>
  (db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations' ORDER BY name",
  ).all() as unknown as { name: string }[]).map((row) => row.name);

const columns = (db: DatabaseSync, table: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as unknown as Array<{
    name: string; type: string; notnull: number; pk: number;
  }>).map(({ name, type, notnull, pk }) => ({ name, type, notnull, pk }));

describe("D1 schema parity", () => {
  it("contains every local product table, column, trigger, and immutable-evidence invariant", () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-schema-parity-"));
    directories.push(directory);
    const localDir = join(directory, "local");
    const localApp = createRoastLogApp({ dataDir: localDir });
    localApp.close();

    const d1Path = join(directory, "d1.sqlite");
    const d1 = new DatabaseSync(d1Path);
    const migrationDirectory = join(process.cwd(), "migrations");
    for (const migration of readdirSync(migrationDirectory)
      .filter((name) => name.endsWith(".sql")).sort())
      d1.exec(readFileSync(join(migrationDirectory, migration), "utf8"));
    const local = new DatabaseSync(join(localDir, "roast-log.sqlite"));

    const localTables = tables(local);
    expect(tables(d1)).toEqual([...localTables, ...D1_ONLY_TABLES].sort());
    for (const table of localTables)
      expect(columns(d1, table), table).toEqual(columns(local, table));

    const localTriggers = new Set((local.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name",
    ).all() as unknown as { name: string }[]).map((row) => row.name));
    const d1Triggers = new Set((d1.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name",
    ).all() as unknown as { name: string }[]).map((row) => row.name));
    expect(d1Triggers).toEqual(localTriggers);

    d1.exec("INSERT INTO roasts (id, status) VALUES ('r', 'DRAFT')");
    d1.exec(`INSERT INTO green_lots
      (id, name, slug, remaining_grams) VALUES ('l', 'Lot', 'lot', 1000)`);
    d1.exec(`INSERT INTO roast_core
      (roast_id, batch, roast_date, green_lot_id, source_classification,
       plan_snapshot_json, created_at)
      VALUES ('r', '01', '2026-08-29', 'l', 'REAL_ARTIFACT', '{}', '2026-08-29')`);
    expect(() => d1.exec("UPDATE roast_core SET plan_snapshot_json = '{\"changed\":true}' WHERE roast_id = 'r'"))
      .toThrow(/immutable/);
    d1.exec("UPDATE roast_core SET is_reference = 1 WHERE roast_id = 'r'");
    d1.exec("INSERT INTO roasts (id, status) VALUES ('r2', 'DRAFT')");
    expect(() => d1.exec(`INSERT INTO roast_core
      (roast_id, batch, roast_date, green_lot_id, source_classification, created_at,
       is_reference)
      VALUES ('r2', '02', '2026-08-29', 'l', 'REAL_ARTIFACT', '2026-08-29', 1)`))
      .toThrow();
    expect(() => d1.exec(`INSERT INTO roast_events
      (id, roast_id, milestone, occurred_at, recorded_at, capture_source,
       initial_capture_source, observations_json)
      VALUES ('e', 'r', 'CHARGE', NULL, '2026-08-29', 'CAPTURED_LIVE',
       'CAPTURED_LIVE', '[]')`)).toThrow();
    d1.exec(`INSERT INTO roast_events
      (id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
       capture_source, initial_capture_source, observations_json)
      VALUES ('legacy', 'r', 'DROP', 600, NULL, '2026-08-29',
       'LEGACY_UNVERIFIED', 'LEGACY_UNVERIFIED', '[]')`);

    /* -- migration 0004: elapsed entered-afterward evidence ---------------- */

    // "9:05 after charge", with no wall-clock time and no CHARGE to tie it to.
    d1.exec(`INSERT INTO roast_events
      (id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
       capture_source, initial_capture_source, observations_json)
      VALUES ('elapsed', 'r', 'FIRST_CRACK_START', 545, NULL, '2026-08-29',
       'ENTERED_AFTERWARD', 'ENTERED_AFTERWARD', '[]')`);

    // CHARGE is the origin an offset is measured FROM. An elapsed-only charge
    // would be the synthetic observation the whole shape exists to prevent.
    expect(() => d1.exec(`INSERT INTO roast_events
      (id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
       capture_source, initial_capture_source, observations_json)
      VALUES ('elapsed-charge', 'r', 'CHARGE', 0, NULL, '2026-08-29',
       'ENTERED_AFTERWARD', 'ENTERED_AFTERWARD', '[]')`)).toThrow();

    // Live capture still means a real moment was observed.
    expect(() => d1.exec(`INSERT INTO roast_events
      (id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
       capture_source, initial_capture_source, observations_json)
      VALUES ('live-elapsed', 'r', 'FIRST_CRACK_START', 545, NULL, '2026-08-29',
       'CAPTURED_LIVE', 'CAPTURED_LIVE', '[]')`)).toThrow();

    // An elapsed row cannot claim live provenance behind a corrected source.
    expect(() => d1.exec(`INSERT INTO roast_events
      (id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
       capture_source, initial_capture_source, observations_json)
      VALUES ('mixed', 'r', 'DROP', 595, NULL, '2026-08-29',
       'ENTERED_AFTERWARD', 'CAPTURED_LIVE', '[]')`)).toThrow();

    // An offset is still required; a shapeless null row is not a shape.
    expect(() => d1.exec(`INSERT INTO roast_events
      (id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
       capture_source, initial_capture_source, observations_json)
      VALUES ('empty', 'r', 'DROP', NULL, NULL, '2026-08-29',
       'ENTERED_AFTERWARD', 'ENTERED_AFTERWARD', '[]')`)).toThrow();
    expect(() => d1.exec(`INSERT INTO empirical_roasts
      (roast_id, source_classification, corrections_json)
      VALUES ('missing', 'REAL_ARTIFACT', '[]')`)).toThrow();
    expect(() => d1.exec(`INSERT INTO roast_event_aggregate_revisions
      (roast_id, revision) VALUES ('missing', 0)`)).toThrow();
    expect(() => d1.exec(`INSERT INTO roast_event_aggregate_revisions
      (roast_id, revision) VALUES ('r', -1)`)).toThrow();
    d1.exec(`INSERT INTO roast_attachments
      (id, roast_id, kind, file_name, media_type, byte_size, created_at,
       source_classification, storage_key)
      VALUES ('a', 'r', 'OTHER', 'a.bin', 'application/octet-stream', 1,
       '2026-08-29', 'REAL_ARTIFACT', NULL)`);
    d1.exec("UPDATE roasts SET status = 'RESTING' WHERE id = 'r'");
    expect(() => d1.exec("DELETE FROM roast_attachments WHERE id = 'a'"))
      .toThrow(/immutable/);
    d1.exec("UPDATE roasts SET status = 'DRAFT' WHERE id = 'r'");
    d1.exec("DELETE FROM roast_attachments WHERE id = 'a'");

    d1.close();
    local.close();
  });
});
