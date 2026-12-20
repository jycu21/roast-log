import { DatabaseSync } from "node:sqlite";

import type {
  CreateGreenLotRequest,
  GreenLot,
  GreenLotSort,
  PatchGreenLotRequest,
} from "../../src/shared/api/contracts";

/**
 * Green lots: ONE authority, the one the planner reads.
 *
 * This is the whole point of the module. `resolvePlan` has always read density
 * and moisture from this table, while the lots screen read and wrote a
 * different store — so an operator could be shown 842 g/L and 10.4% while the
 * planner used nothing at all. Two stores for one fact is not a sync problem to
 * be managed; it is a wrong number waiting to be believed.
 *
 * Stats are DERIVED ON READ from the roasts. Storing an average would go stale
 * the moment a cupping is corrected, and nothing would say so.
 *
 * Inventory is NOT owned here. `remaining_grams` is adjusted by roast creation,
 * and this repository only ever writes it when a caller explicitly asks — see
 * the omitted-versus-null handling in `patch`.
 */

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS green_lots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    origin TEXT,
    process TEXT,
    process_slug TEXT,
    remaining_grams INTEGER NOT NULL CHECK (remaining_grams >= 0),
    density_grams_per_litre REAL,
    moisture_pct REAL,
    producer TEXT,
    variety TEXT,
    altitude TEXT,
    arrival_date TEXT
  );
`;

/**
 * The four columns the roast core's own declaration of this table predates.
 *
 * Added by ALTER rather than by changing that declaration alone, because
 * databases already exist: a CREATE TABLE IF NOT EXISTS is a no-op against
 * them, and a lot sheet that silently dropped the producer on save would be
 * exactly the kind of quiet loss this task is about.
 */
const LATER_COLUMNS: readonly { name: string; type: string }[] = [
  { name: "producer", type: "TEXT" },
  { name: "variety", type: "TEXT" },
  { name: "altitude", type: "TEXT" },
  { name: "arrival_date", type: "TEXT" },
];

export const slugify = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

interface LotRow {
  id: string;
  name: string;
  slug: string;
  origin: string | null;
  process: string | null;
  process_slug: string | null;
  remaining_grams: number;
  density_grams_per_litre: number | null;
  moisture_pct: number | null;
  producer: string | null;
  variety: string | null;
  altitude: string | null;
  arrival_date: string | null;
}

interface StatsRow {
  green_lot_id: string;
  roast_count: number;
  scored_count: number;
  average_score: number | null;
  best_score: number | null;
  worst_score: number | null;
  last_roasted_at: string | null;
}

const emptyStats = (): GreenLot["stats"] => ({
  roastCount: 0,
  scoredCount: 0,
  averageScore: null,
  bestScore: null,
  bestBatch: null,
  spread: null,
  lastRoastedAt: null,
});

/**
 * What the roaster can pick from without inventing a process.
 *
 * Whatever is already on the books, and nothing else. A hardcoded list would
 * either be wrong for this roastery or would quietly become the vocabulary —
 * and the sheet already lets somebody state a new process deliberately.
 */
const SEED_PROCESSES = ["Washed", "Natural", "Honey", "Anaerobic"] as const;

export class SqliteGreenLotRepository {
  readonly #database: DatabaseSync;

  constructor(path: string) {
    this.#database = new DatabaseSync(path);
    this.#database.exec(MIGRATION);
    this.#addLaterColumns();
  }

  close(): void {
    this.#database.close();
  }

  list(sort?: GreenLotSort | null): GreenLot[] {
    const stats = this.#statsByLot();
    const lots = (
      this.#database
        .prepare("SELECT * FROM green_lots ORDER BY name, id")
        .all() as unknown as LotRow[]
    ).map((row) => this.#shape(row, stats));

    if (!sort)
      // Most recently roasted first, matching the lots tab's own default.
      return lots.sort((a, b) =>
        (b.stats.lastRoastedAt ?? "").localeCompare(a.stats.lastRoastedAt ?? ""),
      );

    const key = (lot: GreenLot): string | number => {
      switch (sort.field) {
        case "NAME":
          return lot.name;
        case "ORIGIN":
          return lot.origin ?? "";
        case "PROCESS":
          return lot.process ?? "";
        case "ROAST_COUNT":
          return lot.stats.roastCount;
        case "SCORED_COUNT":
          return lot.stats.scoredCount;
        case "SPREAD":
          return lot.stats.spread ?? -1;
        case "AVERAGE_SCORE":
          return lot.stats.averageScore ?? -1;
      }
    };

    return lots.sort((a, b) => {
      const left = key(a);
      const right = key(b);
      const result =
        typeof left === "string" && typeof right === "string"
          ? left.localeCompare(right)
          : Number(left) - Number(right);
      return sort.direction === "DESC" ? -result : result;
    });
  }

  byId(id: string): GreenLot | null {
    const row = this.#database
      .prepare("SELECT * FROM green_lots WHERE id = ?")
      .get(id) as unknown as LotRow | undefined;
    return row ? this.#shape(row, this.#statsByLot()) : null;
  }

  /** Known processes: everything on the books, plus the usual starting words. */
  processVocabulary(): string[] {
    const rows = this.#database
      .prepare("SELECT DISTINCT process FROM green_lots WHERE process IS NOT NULL")
      .all() as unknown as { process: string }[];
    return [...new Set([...SEED_PROCESSES, ...rows.map((row) => row.process)])].sort(
      (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }),
    );
  }

  create(input: CreateGreenLotRequest): GreenLot {
    const name = input.name.trim();
    const slug = slugify(name);
    const existing = this.#database
      .prepare("SELECT id FROM green_lots WHERE lower(name) = lower(?)")
      .get(name) as { id: string } | undefined;
    if (existing) throw new Error(`A lot named ${name} is already on the books.`);

    const id = `lot-${slug}`;
    this.#database
      .prepare(`
        INSERT INTO green_lots (
          id, name, slug, origin, process, process_slug, remaining_grams,
          density_grams_per_litre, moisture_pct, producer, variety, altitude,
          arrival_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        name,
        slug,
        text(input.origin),
        text(input.process),
        input.process ? slugify(input.process) : null,
        input.remainingGrams ?? 0,
        input.densityGramsPerLitre ?? null,
        input.moisturePct ?? null,
        text(input.producer),
        text(input.variety),
        text(input.altitude),
        text(input.arrivalDate),
      );
    return this.byId(id)!;
  }

  /**
   * OMITTED LEAVES, NULL CLEARS.
   *
   * The lot sheet does not show stock, so it does not send it — and this is
   * where that has to be honoured, or every save would write whatever the form
   * happened to hold over an inventory figure the roasts derived.
   */
  patch(id: string, patch: PatchGreenLotRequest): GreenLot {
    const current = this.byId(id);
    if (!current) throw new Error(`No green lot ${id}.`);

    const assignments: string[] = [];
    const values: (string | number | null)[] = [];
    const set = (column: string, value: string | number | null) => {
      assignments.push(`${column} = ?`);
      values.push(value);
    };

    if (patch.name !== undefined) {
      const name = patch.name.trim();
      const clash = this.#database
        .prepare("SELECT id FROM green_lots WHERE lower(name) = lower(?) AND id <> ?")
        .get(name, id) as { id: string } | undefined;
      if (clash) throw new Error(`A lot named ${name} is already on the books.`);
      set("name", name);
      set("slug", slugify(name));
    }
    if (patch.origin !== undefined) set("origin", text(patch.origin));
    if (patch.producer !== undefined) set("producer", text(patch.producer));
    if (patch.variety !== undefined) set("variety", text(patch.variety));
    if (patch.altitude !== undefined) set("altitude", text(patch.altitude));
    if (patch.arrivalDate !== undefined) set("arrival_date", text(patch.arrivalDate));
    if (patch.process !== undefined) {
      set("process", text(patch.process));
      set("process_slug", patch.process ? slugify(patch.process) : null);
    }
    // A measurement cleared to null is a real edit: it says the reading is
    // gone, which is different from never having taken one but equally honest.
    if (patch.densityGramsPerLitre !== undefined)
      set("density_grams_per_litre", patch.densityGramsPerLitre);
    if (patch.moisturePct !== undefined) set("moisture_pct", patch.moisturePct);
    if (patch.remainingGrams !== undefined) set("remaining_grams", patch.remainingGrams);

    if (assignments.length === 0) return current;
    this.#database
      .prepare(`UPDATE green_lots SET ${assignments.join(", ")} WHERE id = ?`)
      .run(...values, id);
    return this.byId(id)!;
  }

  #shape(row: LotRow, stats: Map<string, GreenLot["stats"]>): GreenLot {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      origin: row.origin,
      process: row.process,
      processSlug: row.process_slug,
      producer: row.producer,
      variety: row.variety,
      altitude: row.altitude,
      arrivalDate: row.arrival_date,
      remainingGrams: row.remaining_grams,
      // Stored as REAL so one column serves both a whole g/L reading and a
      // fractional moisture percentage; the wire says density is an integer.
      densityGramsPerLitre:
        row.density_grams_per_litre === null
          ? null
          : Math.round(row.density_grams_per_litre),
      moisturePct: row.moisture_pct,
      stats: stats.get(row.id) ?? emptyStats(),
    };
  }

  #statsByLot(): Map<string, GreenLot["stats"]> {
    const rows = this.#database
      .prepare(`
        SELECT green_lot_id,
               COUNT(*) AS roast_count,
               COUNT(cupping_json) AS scored_count,
               AVG(COALESCE(json_extract(cupping_json, '$.score'), json_extract(cupping_json, '$.total'))) AS average_score,
               MAX(COALESCE(json_extract(cupping_json, '$.score'), json_extract(cupping_json, '$.total'))) AS best_score,
               MIN(COALESCE(json_extract(cupping_json, '$.score'), json_extract(cupping_json, '$.total'))) AS worst_score,
               MAX(roast_date) AS last_roasted_at
          FROM roast_core
         GROUP BY green_lot_id
      `)
      .all() as unknown as StatsRow[];

    // The batch behind the best score, in one pass over the scored roasts.
    const bestBatch = new Map<string, string>();
    for (const row of this.#database
      .prepare(`
        SELECT green_lot_id, batch, COALESCE(json_extract(cupping_json, '$.score'), json_extract(cupping_json, '$.total')) AS total
          FROM roast_core
         WHERE cupping_json IS NOT NULL
         ORDER BY green_lot_id, total DESC, batch
      `)
      .all() as unknown as { green_lot_id: string; batch: string }[])
      if (!bestBatch.has(row.green_lot_id))
        bestBatch.set(row.green_lot_id, row.batch);

    return new Map(
      rows.map((row) => [
        row.green_lot_id,
        {
          roastCount: row.roast_count,
          scoredCount: row.scored_count,
          averageScore: row.scored_count > 0 ? row.average_score : null,
          bestScore: row.scored_count > 0 ? row.best_score : null,
          bestBatch: bestBatch.get(row.green_lot_id) ?? null,
          // Half the range. Meaningless with one score, so it stays null.
          spread:
            row.scored_count > 1 && row.best_score !== null && row.worst_score !== null
              ? (row.best_score - row.worst_score) / 2
              : null,
          lastRoastedAt: row.last_roasted_at,
        },
      ]),
    );
  }

  #addLaterColumns(): void {
    const present = new Set(
      (
        this.#database.prepare("PRAGMA table_info(green_lots)").all() as unknown as {
          name: string;
        }[]
      ).map((column) => column.name),
    );
    for (const column of LATER_COLUMNS)
      if (!present.has(column.name))
        this.#database.exec(
          `ALTER TABLE green_lots ADD COLUMN ${column.name} ${column.type}`,
        );
  }
}

/** Trimmed, with blank treated as unrecorded rather than "recorded as blank". */
const text = (value: string | null | undefined): string | null => {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};
