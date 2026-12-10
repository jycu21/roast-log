import type { Lot, LotFields } from "../../src/shared/api/contracts";
import { sql, type Store } from "../store";

/** Node adds these; the Worker gets them from migrations/0006_lot_fields.sql. */
export const LOT_COLUMNS: readonly [string, string][] = [
  ["short_name", "TEXT"],
  ["region", "TEXT"],
  ["altitude_min_m", "INTEGER"],
  ["altitude_max_m", "INTEGER"],
  ["supplier", "TEXT"],
  ["crop_year", "TEXT"],
  ["received_grams", "INTEGER"],
];

/** Run once, when received_grams first appears: no lot's stock moves. */
export const BACKFILL_RECEIVED = `UPDATE green_lots SET received_grams = remaining_grams + COALESCE(
  (SELECT SUM(green_in_grams) FROM roast_core WHERE roast_core.green_lot_id = green_lots.id), 0)`;

const SEED_PROCESSES = ["Washed", "Natural", "Honey", "Anaerobic"];

export class LotError extends Error {
  readonly code: "NOT_FOUND" | "INVALID_ACTION";

  constructor(code: "NOT_FOUND" | "INVALID_ACTION", message: string) {
    super(message);
    this.code = code;
  }
}

interface LotRow {
  id: string;
  name: string;
  short_name: string | null;
  origin: string | null;
  region: string | null;
  variety: string | null;
  altitude_min_m: number | null;
  altitude_max_m: number | null;
  supplier: string | null;
  crop_year: string | null;
  arrival_date: string | null;
  process: string | null;
  received_grams: number | null;
  charged_grams: number;
  density_grams_per_litre: number | null;
  moisture_pct: number | null;
}

const SELECT = `
  SELECT green_lots.*, COALESCE(
    (SELECT SUM(green_in_grams) FROM roast_core WHERE roast_core.green_lot_id = green_lots.id), 0) AS charged_grams
  FROM green_lots`;

const toLot = (row: LotRow): Lot => ({
  id: row.id,
  name: row.name,
  shortName: row.short_name,
  origin: row.origin,
  region: row.region,
  variety: row.variety,
  altitudeMinM: row.altitude_min_m,
  altitudeMaxM: row.altitude_max_m,
  supplier: row.supplier,
  cropYear: row.crop_year,
  receivedDate: row.arrival_date,
  process: row.process,
  receivedGrams: row.received_grams,
  stockGrams: row.received_grams === null ? null : row.received_grams - row.charged_grams,
  densityGramsPerLitre: row.density_grams_per_litre,
  moisturePct: row.moisture_pct,
});

const slugify = (value: string): string =>
  value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "lot";

const processSlug = (process: string | null) => (process === null ? null : slugify(process));

export const createLotRepository = (store: Store) => {
  const get = async (id: string): Promise<Lot> => {
    const row = await store.first<LotRow>(sql(`${SELECT} WHERE id = ?`, id));
    if (!row) throw new LotError("NOT_FOUND", `No lot ${id}.`);
    return toLot(row);
  };

  const list = async () => {
    const rows = await store.all<LotRow>(sql(`${SELECT} ORDER BY rowid DESC`));
    const processes = new Set<string>(SEED_PROCESSES);
    for (const row of rows) if (row.process) processes.add(row.process);
    return {
      lots: rows.map(toLot),
      processes: [...processes].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })),
    };
  };

  const refuseTakenName = async (name: string, exceptId: string | null) => {
    const taken = await store.first<{ id: string }>(
      sql("SELECT id FROM green_lots WHERE lower(name) = lower(?) AND id IS NOT ?", name, exceptId),
    );
    if (taken) throw new LotError("INVALID_ACTION", `${name} already exists.`);
  };

  const create = async (lot: LotFields): Promise<Lot> => {
    await refuseTakenName(lot.name, null);
    const id = `lot-${crypto.randomUUID()}`;
    const base = slugify(lot.name);
    const clash = await store.first(sql("SELECT 1 FROM green_lots WHERE slug = ?", base));
    const slug = clash ? `${base}-${id.slice(4, 10)}` : base;
    await store.batch([
      sql(
        `INSERT INTO green_lots (id, name, slug, origin, process, process_slug, remaining_grams,
           density_grams_per_litre, moisture_pct, producer, variety, altitude, arrival_date,
           short_name, region, altitude_min_m, altitude_max_m, supplier, crop_year, received_grams)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, lot.name, slug, lot.origin, lot.process, processSlug(lot.process), lot.receivedGrams ?? 0,
        lot.densityGramsPerLitre, lot.moisturePct, lot.variety, lot.receivedDate,
        lot.shortName, lot.region, lot.altitudeMinM, lot.altitudeMaxM, lot.supplier, lot.cropYear, lot.receivedGrams,
      ),
    ]);
    return get(id);
  };

  const save = async (id: string, lot: LotFields): Promise<Lot> => {
    await get(id);
    await refuseTakenName(lot.name, id);
    await store.batch([
      sql(
        `UPDATE green_lots SET name = ?, origin = ?, process = ?, process_slug = ?,
           density_grams_per_litre = ?, moisture_pct = ?, variety = ?, arrival_date = ?,
           short_name = ?, region = ?, altitude_min_m = ?, altitude_max_m = ?, supplier = ?,
           crop_year = ?, received_grams = ?
         WHERE id = ?`,
        lot.name, lot.origin, lot.process, processSlug(lot.process), lot.densityGramsPerLitre, lot.moisturePct,
        lot.variety, lot.receivedDate, lot.shortName, lot.region, lot.altitudeMinM, lot.altitudeMaxM,
        lot.supplier, lot.cropYear, lot.receivedGrams, id,
      ),
    ]);
    return get(id);
  };

  return { list, get, create, save };
};

export type LotRepository = ReturnType<typeof createLotRepository>;
