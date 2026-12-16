import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WHOLE_GRAMS } from "./repository";

const migrations = join(process.cwd(), "migrations");
const files = readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort();

const databaseBefore = (last: string) => {
  const db = new DatabaseSync(":memory:");
  for (const file of files.slice(0, files.indexOf(last))) db.exec(readFileSync(join(migrations, file), "utf8"));
  db.exec(`INSERT INTO machines (id, name, active) VALUES ('m10', 'Kaleido M10', 1);
    INSERT INTO green_lots (id, name, slug, remaining_grams) VALUES ('lot', 'Kayon', 'kayon', 3000);
    INSERT INTO machine_batch_sizes (machine_id, grams, charge_c, rows_json, slot_id) VALUES ('m10', 833.33, 205, '[]', 'slot-833');
    INSERT INTO machine_batch_sizes (machine_id, grams, charge_c, rows_json, slot_id) VALUES ('m10', 500, NULL, NULL, 'slot-500');
    INSERT INTO roasts (id, status) VALUES ('r9', 'RESTING');
    INSERT INTO roast_plans (id, lot_id, roaster_id, grams, source_kind, source_rows_json, rows_json, roast_id, updated_at, sheet_json)
      VALUES ('open', 'lot', 'm10', 833.33, 'BLANK', '[]', '[]', NULL, 'now', '{"nominalGrams":833.33}'),
             ('locked', 'lot', 'm10', 833.33, 'BLANK', '[]', '[]', 'r9', 'now', NULL);`);
  return db;
};
const MIGRATION = "0013_whole_gram_tables.sql";
const migrate = (db: DatabaseSync) => db.exec(readFileSync(join(migrations, MIGRATION), "utf8"));

describe("0013 whole-gram tables", () => {
  it("moves 833.33 g to 833 g, keeps the slot and its table, and leaves what was recorded", () => {
    const db = databaseBefore(MIGRATION);
    migrate(db);
    expect(db.prepare("SELECT slot_id, grams, revision, charge_c FROM machine_batch_sizes ORDER BY grams DESC").all())
      .toEqual([{ slot_id: "slot-833", grams: 833, revision: 1, charge_c: 205 }, { slot_id: "slot-500", grams: 500, revision: 0, charge_c: null }]);
    expect(db.prepare("SELECT id, grams, revision, sheet_json FROM roast_plans ORDER BY id").all()).toEqual([
      { id: "locked", grams: 833.33, revision: 0, sheet_json: null },
      { id: "open", grams: 833, revision: 1, sheet_json: '{"nominalGrams":833}' },
    ]);
  });

  it("stops when a rounded size would land on one already saved", () => {
    const db = databaseBefore(MIGRATION);
    db.exec("INSERT INTO machine_batch_sizes (machine_id, grams, charge_c, rows_json, slot_id) VALUES ('m10', 833, NULL, NULL, 'slot-taken')");
    expect(() => migrate(db)).toThrow(/CHECK/);
  });

  it("runs the same statements as the local database, and they can run again", () => {
    expect(readFileSync(join(migrations, MIGRATION), "utf8")).toContain(WHOLE_GRAMS);
    const db = databaseBefore(MIGRATION);
    migrate(db);
    db.exec(WHOLE_GRAMS);
    expect(db.prepare("SELECT revision FROM machine_batch_sizes WHERE slot_id = 'slot-833'").get()).toEqual({ revision: 1 });
  });
});
