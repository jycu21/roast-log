import { needsTypedSheet, validateManualSheet } from "../../src/entities/run-sheet/manual-sheet";
import { isReachable } from "../../src/entities/roast/machine";
import type {
  Roaster,
  RoasterControl,
  RoasterSize,
  SaveControlsRequest,
  SaveSizeRequest,
} from "../../src/shared/api/contracts";
import { sql, type Statement, type Store } from "../store";

/**
 * Node creates these tables here; the Worker gets them from
 * migrations/0005_roasters.sql. The schema parity test holds the two together.
 */
export const ROASTER_SCHEMA = `
  CREATE TABLE IF NOT EXISTS machine_controls (
    id TEXT PRIMARY KEY,
    machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    min_value REAL,
    max_value REAL,
    step REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS machine_batch_sizes (
    machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    grams INTEGER NOT NULL,
    charge_c REAL,
    rows_json TEXT,
    PRIMARY KEY (machine_id, grams)
  );
`;
/** Kept verbatim in migrations/0013_whole_gram_tables.sql. Safe to run again. */
export const WHOLE_GRAMS = `-- 833.33 g becomes 833 g. Recorded charges and locked plans keep what was weighed.
UPDATE machine_batch_sizes SET grams = CAST(ROUND(grams) AS INTEGER), revision = revision + 1
  WHERE grams <> CAST(grams AS INTEGER)
    AND NOT EXISTS (SELECT 1 FROM machine_batch_sizes other
      WHERE other.machine_id = machine_batch_sizes.machine_id AND other.grams = CAST(ROUND(machine_batch_sizes.grams) AS INTEGER));
UPDATE roast_plans SET grams = CAST(ROUND(grams) AS INTEGER), revision = revision + 1,
    sheet_json = CASE WHEN json_extract(sheet_json, '$.nominalGrams') IS NULL THEN sheet_json
      ELSE json_set(sheet_json, '$.nominalGrams', CAST(ROUND(json_extract(sheet_json, '$.nominalGrams')) AS INTEGER)) END
  WHERE roast_id IS NULL AND grams <> CAST(grams AS INTEGER);
UPDATE OR IGNORE lot_profiles SET grams = CAST(ROUND(grams) AS INTEGER) WHERE grams <> CAST(grams AS INTEGER);

-- Stops here if a rounded size would collide with one already saved.
CREATE TABLE whole_gram_check (fractional INTEGER NOT NULL CHECK (fractional = 0));
INSERT INTO whole_gram_check SELECT
  (SELECT COUNT(*) FROM machine_batch_sizes WHERE grams <> CAST(grams AS INTEGER)) +
  (SELECT COUNT(*) FROM roast_plans WHERE roast_id IS NULL AND grams <> CAST(grams AS INTEGER)) +
  (SELECT COUNT(*) FROM lot_profiles WHERE grams <> CAST(grams AS INTEGER));
DROP TABLE whole_gram_check;`;

export const ROASTER_SEEDED_COLUMN =
  "ALTER TABLE machines ADD COLUMN roaster_seeded INTEGER NOT NULL DEFAULT 0";

/** Seed controls, by the name authored configuration knows a machine by. */
const SEED_CONTROLS: Record<string, readonly Omit<RoasterControl, "id">[]> = {
  // As verified on the machine: airflow steps by 5 %, the drum's range is unknown.
  "Kaleido M10": [
    { name: "Heat", unit: "%", min: 0, max: 100, step: 5 },
    { name: "Air", unit: "%", min: 0, max: 100, step: 5 },
    { name: "Drum", unit: "rpm", min: null, max: null, step: 10 },
  ],
};

export class RoasterError extends Error {
  readonly code: "NOT_FOUND" | "INVALID_ACTION";

  constructor(code: "NOT_FOUND" | "INVALID_ACTION", message: string) {
    super(message);
    this.code = code;
  }
}

interface MachineRow { active: number; default_slot_id: string | null; config_revision: number; bt_probe: string | null; controls_verified: number; id: string; name: string; config_key: string | null; last_used_at: string | null }
interface ControlRow {
  allowed_json: string | null;
  id: string; machine_id: string; name: string; unit: string;
  min_value: number | null; max_value: number | null; step: number;
}
interface SizeRow { slot_id: string; revision: number; machine_id: string; grams: number; charge_c: number | null; rows_json: string | null }

const toControl = (row: ControlRow): RoasterControl => ({
  ...(row.allowed_json ? { allowed: JSON.parse(row.allowed_json) } : {}),
  id: row.id, name: row.name, unit: row.unit, min: row.min_value, max: row.max_value, step: row.step,
});

const toSize = (row: SizeRow): RoasterSize => ({
  slotId: row.slot_id, revision: row.revision, grams: row.grams,
  chargeC: row.charge_c,
  rows: row.rows_json === null ? null : (JSON.parse(row.rows_json) as RoasterSize["rows"]),
});

const insertControl = (machineId: string, position: number, control: Omit<RoasterControl, "id">, id: string) =>
  sql(
    `INSERT INTO machine_controls (id, machine_id, position, name, unit, min_value, max_value, step, allowed_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, machineId, position, control.name, control.unit, control.min, control.max, control.step, control.allowed ? JSON.stringify(control.allowed) : null,
  );

export const createRoasterRepository = (store: Store) => {
  /** Seeds each machine once; a machine emptied on purpose stays empty. */
  const seed = async () => {
    const unseeded = await store.all<MachineRow>(
      sql("SELECT id, name, config_key FROM machines WHERE roaster_seeded = 0"),
    );
    for (const machine of unseeded) {
      const controls = SEED_CONTROLS[machine.config_key ?? machine.name] ?? [];
      const sizes = await store.all<{ grams: number }>(
        sql(
          `SELECT DISTINCT nominal_batch_size_g AS grams FROM machine_batch_profiles
           WHERE machine_id IN (?, ?)`,
          machine.id, machine.config_key ?? machine.name,
        ),
      );
      await store.batch([
        ...controls.map((control, position) =>
          insertControl(machine.id, position, control, `${machine.id}:${control.name.toLowerCase()}`)),
        ...sizes.map(({ grams }) =>
          sql(
            "INSERT OR IGNORE INTO machine_batch_sizes (machine_id, grams, charge_c, rows_json, slot_id) VALUES (?, ?, NULL, NULL, lower(hex(randomblob(16))))",
            machine.id, grams,
          )),
        sql("UPDATE machines SET roaster_seeded = 1 WHERE id = ? AND roaster_seeded = 0", machine.id),
      ]);
    }
  };

  const list = async (): Promise<Roaster[]> => {
    await seed();
    const [machines, controls, sizes] = await Promise.all([
      // Removed roasters come too, marked, so their roasts and plans can still name them.
      store.all<MachineRow>(sql("SELECT id, name, active, config_key, last_used_at, bt_probe, controls_verified, config_revision, default_slot_id FROM machines ORDER BY rowid")),
      store.all<ControlRow>(sql("SELECT * FROM machine_controls ORDER BY machine_id, position")),
      store.all<SizeRow>(sql("SELECT * FROM machine_batch_sizes ORDER BY machine_id, grams DESC")),
    ]);
    return machines.map((machine) => ({
      id: machine.id,
      name: machine.name,
      retired: machine.active === 0,
      configRevision: machine.config_revision, btProbe: machine.bt_probe, verified: machine.controls_verified === 1,
      defaultSlotId: sizes.some((s) => s.slot_id === machine.default_slot_id) ? machine.default_slot_id : null,
      lastUsedAt: machine.last_used_at,
      controls: controls.filter((c) => c.machine_id === machine.id).map(toControl),
      sizes: sizes.filter((s) => s.machine_id === machine.id).map(toSize),
    }));
  };

  const get = async (machineId: string): Promise<Roaster> => {
    const roaster = (await list()).find((r) => r.id === machineId);
    if (!roaster) throw new RoasterError("NOT_FOUND", `No roaster ${machineId}.`);
    return roaster;
  };

  const create = async (name: string): Promise<Roaster> => {
    // A deleted roaster's name is free again: the new one starts blank.
    const taken = await store.first(sql("SELECT 1 FROM machines WHERE lower(name) = lower(?) AND active = 1", name));
    if (taken) throw new RoasterError("INVALID_ACTION", `${name} already exists.`);
    const id = `machine-${crypto.randomUUID()}`;
    await store.batch([
      sql(
        `INSERT INTO machines (id, name, active, last_used_at, config_key, type_text, roaster_seeded)
         VALUES (?, ?, 1, NULL, NULL, NULL, 1)`,
        id, name,
      ),
    ]);
    return get(id);
  };

  const saveControls = async (machineId: string, request: SaveControlsRequest): Promise<Roaster> => {
    const current = await get(machineId);
    if (request.configRevision !== undefined && current.configRevision !== request.configRevision)
      throw new RoasterError("INVALID_ACTION", "Reload the current controller configuration.");
    const { controls } = request;
    const ids = new Set<string>();
    for (const control of controls) {
      if (control.id && (ids.has(control.id) || !current.controls.some(c => c.id === control.id)))
        throw new RoasterError("INVALID_ACTION", "Use distinct controls from this roaster.");
      if (control.id) ids.add(control.id);
      if (control.allowed?.some(value => !isReachable({ ...control, increment: control.step }, value)))
        throw new RoasterError("INVALID_ACTION", "Allowed settings must fit the bounds and step.");
    }
    const statements: Statement[] = [sql("DELETE FROM machine_controls WHERE machine_id = ?", machineId)];
    controls.forEach((control, position) =>
      statements.push(insertControl(machineId, position, control, control.id ?? crypto.randomUUID())));
    statements.push(sql("UPDATE machines SET config_revision = config_revision + 1, bt_probe = ?, controls_verified = ? WHERE id = ?",
      request.btProbe === undefined ? current.btProbe ?? null : request.btProbe, Number(request.verified === true), machineId));
    await store.batch(statements);
    return get(machineId);
  };

  const saveSize = async (machineId: string, grams: number, size: SaveSizeRequest): Promise<Roaster> => {
    const machine = await get(machineId);
    const was = machine.sizes.find((s) => s.grams === grams);
    if (size.revision !== undefined && size.revision !== (was?.revision ?? 0))
      throw new RoasterError("INVALID_ACTION", "This table changed. Reload before saving.");
    if (size.rows && needsTypedSheet(size.rows)) {
      const { errors } = validateManualSheet(machine, size.rows, size.chargeC, null);
      if (errors.length) throw new RoasterError("INVALID_ACTION", errors[0]!);
    }
    await store.batch([
      sql(
        `INSERT INTO machine_batch_sizes (machine_id, grams, charge_c, rows_json, slot_id) VALUES (?, ?, ?, ?, lower(hex(randomblob(16))))
         ON CONFLICT (machine_id, grams) DO UPDATE SET charge_c = excluded.charge_c, rows_json = excluded.rows_json,
           revision = revision + 1`,
        machineId, grams, size.chargeC, size.rows === null ? null : JSON.stringify(size.rows),
      ),
    ]);
    return get(machineId);
  };

  const removeSize = async (machineId: string, grams: number): Promise<Roaster> => {
    await get(machineId);
    await store.batch([
      sql("DELETE FROM machine_batch_sizes WHERE machine_id = ? AND grams = ?", machineId, grams),
    ]);
    return get(machineId);
  };

  /**
   * Deletes a roaster. One added here that never ran a roast or held a plan
   * goes with its controls and sizes. Any other keeps its row, marked deleted,
   * so its roasts and plans keep their roaster and run sheet columns, and a
   * built-in roaster is not seeded back on the next start.
   */
  const remove = async (machineId: string): Promise<{ deleted: boolean }> => {
    const machine = await store.first<{ config_key: string | null; used: number }>(
      sql(
        `SELECT config_key,
           (SELECT COUNT(*) FROM roast_core WHERE roaster_id = m.id) +
           (SELECT COUNT(*) FROM roast_plans WHERE roaster_id = m.id) +
           (SELECT COUNT(*) FROM lot_profiles WHERE roaster_id = m.id) AS used
         FROM machines m WHERE id = ? AND active = 1`,
        machineId,
      ),
    );
    if (!machine) throw new RoasterError("NOT_FOUND", `No roaster ${machineId}.`);
    const deleted = machine.config_key === null && machine.used === 0;
    await store.batch([
      deleted
        ? sql("DELETE FROM machines WHERE id = ?", machineId)
        : sql("UPDATE machines SET active = 0 WHERE id = ?", machineId),
    ]);
    return { deleted };
  };

  /** The batch size Record roast starts on, for every coffee. Null clears it. */
  const setDefault = async (machineId: string, slotId: string | null): Promise<Roaster> => {
    const machine = await get(machineId);
    if (slotId !== null && !machine.sizes.some((s) => s.slotId === slotId))
      throw new RoasterError("INVALID_ACTION", "Pick a batch size of this roaster.");
    await store.batch([sql("UPDATE machines SET default_slot_id = ? WHERE id = ?", slotId, machineId)]);
    return get(machineId);
  };

  return { list, get, create, remove, saveControls, saveSize, removeSize, setDefault };
};

export type RoasterRepository = ReturnType<typeof createRoasterRepository>;
