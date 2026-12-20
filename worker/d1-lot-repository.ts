import type {
  CreateGreenLotRequest,
  GreenLot,
  GreenLotSort,
  PatchGreenLotRequest,
} from "../src/shared/api/contracts";
import { all, first, run } from "./d1";

const slugify = (value: string): string =>
  value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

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

const SEED_PROCESSES = ["Washed", "Natural", "Honey", "Anaerobic"] as const;

const text = (value: string | null | undefined): string | null => {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

export class D1GreenLotRepository {
  constructor(private readonly db: D1Database) {}

  close(): void {}

  async list(sort?: GreenLotSort | null): Promise<GreenLot[]> {
    const stats = await this.statsByLot();
    const lots = (await all<LotRow>(this.db, "SELECT * FROM green_lots ORDER BY name, id"))
      .map((row) => this.shape(row, stats));
    if (!sort)
      return lots.sort((a, b) =>
        (b.stats.lastRoastedAt ?? "").localeCompare(a.stats.lastRoastedAt ?? ""),
      );
    const key = (lot: GreenLot): string | number => {
      switch (sort.field) {
        case "NAME": return lot.name;
        case "ORIGIN": return lot.origin ?? "";
        case "PROCESS": return lot.process ?? "";
        case "ROAST_COUNT": return lot.stats.roastCount;
        case "SCORED_COUNT": return lot.stats.scoredCount;
        case "SPREAD": return lot.stats.spread ?? -1;
        case "AVERAGE_SCORE": return lot.stats.averageScore ?? -1;
      }
    };
    return lots.sort((a, b) => {
      const left = key(a);
      const right = key(b);
      const result = typeof left === "string" && typeof right === "string"
        ? left.localeCompare(right)
        : Number(left) - Number(right);
      return sort.direction === "DESC" ? -result : result;
    });
  }

  async byId(id: string): Promise<GreenLot | null> {
    const [row, stats] = await Promise.all([
      first<LotRow>(this.db, "SELECT * FROM green_lots WHERE id = ?", id),
      this.statsByLot(),
    ]);
    return row ? this.shape(row, stats) : null;
  }

  async processVocabulary(): Promise<string[]> {
    const rows = await all<{ process: string }>(
      this.db,
      "SELECT DISTINCT process FROM green_lots WHERE process IS NOT NULL",
    );
    return [...new Set([...SEED_PROCESSES, ...rows.map((row) => row.process)])]
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }

  async create(input: CreateGreenLotRequest): Promise<GreenLot> {
    const name = input.name.trim();
    const existing = await first<{ id: string }>(
      this.db,
      "SELECT id FROM green_lots WHERE lower(name) = lower(?)",
      name,
    );
    if (existing) throw new Error(`A lot named ${name} is already on the books.`);
    const slug = slugify(name);
    const id = `lot-${slug}`;
    await run(
      this.db,
      `INSERT INTO green_lots (
         id, name, slug, origin, process, process_slug, remaining_grams,
         density_grams_per_litre, moisture_pct, producer, variety, altitude, arrival_date
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    return (await this.byId(id))!;
  }

  async patch(id: string, patch: PatchGreenLotRequest): Promise<GreenLot> {
    const current = await this.byId(id);
    if (!current) throw new Error(`No green lot ${id}.`);
    const assignments: string[] = [];
    const values: unknown[] = [];
    const set = (column: string, value: unknown) => {
      assignments.push(`${column} = ?`);
      values.push(value);
    };
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      const clash = await first<{ id: string }>(
        this.db,
        "SELECT id FROM green_lots WHERE lower(name) = lower(?) AND id <> ?",
        name,
        id,
      );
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
    if (patch.densityGramsPerLitre !== undefined)
      set("density_grams_per_litre", patch.densityGramsPerLitre);
    if (patch.moisturePct !== undefined) set("moisture_pct", patch.moisturePct);
    if (patch.remainingGrams !== undefined) set("remaining_grams", patch.remainingGrams);
    if (assignments.length > 0)
      await run(
        this.db,
        `UPDATE green_lots SET ${assignments.join(", ")} WHERE id = ?`,
        ...values,
        id,
      );
    return (await this.byId(id))!;
  }

  private shape(row: LotRow, stats: Map<string, GreenLot["stats"]>): GreenLot {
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
      densityGramsPerLitre: row.density_grams_per_litre === null
        ? null
        : Math.round(row.density_grams_per_litre),
      moisturePct: row.moisture_pct,
      stats: stats.get(row.id) ?? emptyStats(),
    };
  }

  private async statsByLot(): Promise<Map<string, GreenLot["stats"]>> {
    const [rows, scored] = await Promise.all([
      all<StatsRow>(this.db, `
        SELECT green_lot_id, COUNT(*) AS roast_count,
               COUNT(cupping_json) AS scored_count,
               AVG(COALESCE(json_extract(cupping_json, '$.score'), json_extract(cupping_json, '$.total'))) AS average_score,
               MAX(COALESCE(json_extract(cupping_json, '$.score'), json_extract(cupping_json, '$.total'))) AS best_score,
               MIN(COALESCE(json_extract(cupping_json, '$.score'), json_extract(cupping_json, '$.total'))) AS worst_score,
               MAX(roast_date) AS last_roasted_at
          FROM roast_core GROUP BY green_lot_id`),
      all<{ green_lot_id: string; batch: string }>(this.db, `
        SELECT green_lot_id, batch, COALESCE(json_extract(cupping_json, '$.score'), json_extract(cupping_json, '$.total')) AS total
          FROM roast_core WHERE cupping_json IS NOT NULL
         ORDER BY green_lot_id, total DESC, batch`),
    ]);
    const bestBatch = new Map<string, string>();
    for (const row of scored)
      if (!bestBatch.has(row.green_lot_id)) bestBatch.set(row.green_lot_id, row.batch);
    return new Map(rows.map((row) => [
      row.green_lot_id,
      {
        roastCount: row.roast_count,
        scoredCount: row.scored_count,
        averageScore: row.scored_count > 0 ? row.average_score : null,
        bestScore: row.scored_count > 0 ? row.best_score : null,
        bestBatch: bestBatch.get(row.green_lot_id) ?? null,
        spread: row.scored_count > 1 && row.best_score !== null && row.worst_score !== null
          ? (row.best_score - row.worst_score) / 2
          : null,
        lastRoastedAt: row.last_roasted_at,
      },
    ]));
  }
}
