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

interface MachineRow { id: string; name: string; config_key: string | null; last_used_at: string | null }
interface ControlRow {
  id: string; machine_id: string; name: string; unit: string;
  min_value: number | null; max_value: number | null; step: number;
}
interface SizeRow { machine_id: string; grams: number; charge_c: number | null; rows_json: string | null }

const toControl = (row: ControlRow): RoasterControl => ({
  id: row.id, name: row.name, unit: row.unit, min: row.min_value, max: row.max_value, step: row.step,
});

const toSize = (row: SizeRow): RoasterSize => ({
  grams: row.grams,
  chargeC: row.charge_c,
  rows: row.rows_json === null ? null : (JSON.parse(row.rows_json) as RoasterSize["rows"]),
});

const insertControl = (machineId: string, position: number, control: Omit<RoasterControl, "id">, id: string) =>
  sql(
    `INSERT INTO machine_controls (id, machine_id, position, name, unit, min_value, max_value, step)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id, machineId, position, control.name, control.unit, control.min, control.max, control.step,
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
            "INSERT OR IGNORE INTO machine_batch_sizes (machine_id, grams, charge_c, rows_json) VALUES (?, ?, NULL, NULL)",
            machine.id, grams,
          )),
        sql("UPDATE machines SET roaster_seeded = 1 WHERE id = ? AND roaster_seeded = 0", machine.id),
      ]);
    }
  };

  const list = async (): Promise<Roaster[]> => {
    await seed();
    const [machines, controls, sizes] = await Promise.all([
      store.all<MachineRow>(sql("SELECT id, name, config_key, last_used_at FROM machines WHERE active = 1 ORDER BY rowid")),
      store.all<ControlRow>(sql("SELECT * FROM machine_controls ORDER BY machine_id, position")),
      store.all<SizeRow>(sql("SELECT * FROM machine_batch_sizes ORDER BY machine_id, grams DESC")),
    ]);
    return machines.map((machine) => ({
      id: machine.id,
      name: machine.name,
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
    const taken = await store.first(sql("SELECT 1 FROM machines WHERE lower(name) = lower(?)", name));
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

  const saveControls = async (machineId: string, { controls }: SaveControlsRequest): Promise<Roaster> => {
    await get(machineId);
    const statements: Statement[] = [sql("DELETE FROM machine_controls WHERE machine_id = ?", machineId)];
    controls.forEach((control, position) =>
      statements.push(insertControl(machineId, position, control, control.id ?? crypto.randomUUID())));
    await store.batch(statements);
    return get(machineId);
  };

  const saveSize = async (machineId: string, grams: number, size: SaveSizeRequest): Promise<Roaster> => {
    await get(machineId);
    await store.batch([
      sql(
        `INSERT INTO machine_batch_sizes (machine_id, grams, charge_c, rows_json) VALUES (?, ?, ?, ?)
         ON CONFLICT (machine_id, grams) DO UPDATE SET charge_c = excluded.charge_c, rows_json = excluded.rows_json`,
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

  return { list, get, create, saveControls, saveSize, removeSize };
};

export type RoasterRepository = ReturnType<typeof createRoasterRepository>;
