import { DatabaseSync } from "node:sqlite";

import { deriveRoastMetrics } from "../../src/entities/roast/derived-metrics";
import { DRY_TOLERANCE_SECONDS } from "../../src/features/roasts/lib/comparison-strip";
import type { PlanningRoastRecord } from "../../src/features/roasts/lib/resolve-plan-operation";
import {
  AcceptedRoastPlanSnapshotSchema,
  CreateRoastRequestSchema,
  CreateRoastResponseSchema,
  PatchRoastRequestSchema,
  RoastContextSchema,
  RoastDetailRestSchema,
  RoastEventSchema,
  RoastListRequestSchema,
  RoastListResponseSchema,
  WorklistProjectionSchema,
  type CreateRoastRequest,
  type CreateRoastResponse,
  type PatchRoastRequest,
  type RoastContext,
  type RoastDetailRest,
  type RoastEvent,
  type RoastListRequest,
  type RoastListResponse,
  type RoastListRow,
  type WorklistProjection,
} from "../../src/shared/api/contracts";

const MIGRATION = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS roasts (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (
      status IN ('DRAFT', 'RESTING', 'READY', 'CUPPED', 'ABORTED')
    )
  );

  CREATE TABLE IF NOT EXISTS green_lots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    origin TEXT,
    process TEXT,
    process_slug TEXT,
    remaining_grams INTEGER NOT NULL CHECK (remaining_grams >= 0),
    density_grams_per_litre REAL,
    moisture_pct REAL
  );

  /*
   * The machine catalogue.
   *
   * config_key is the name AUTHORED CONFIGURATION knows the machine by, and it
   * is not the same fact as the name on screen. Configs and batch profiles are
   * both keyed by that name, so without this column renaming "Kaleido M10"
   * would quietly detach it from its heating traits, its channels and every
   * profile the planner resolves against — a rename that breaks planning and
   * says nothing. Null for a machine somebody added here: it has no authored
   * configuration to lose.
   *
   * type_text is the Type column for those same machines. Authored ones take it
   * from their configuration instead.
   */
  CREATE TABLE IF NOT EXISTS machines (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    last_used_at TEXT,
    config_key TEXT,
    type_text TEXT
  );

  CREATE TABLE IF NOT EXISTS roast_core (
    roast_id TEXT PRIMARY KEY REFERENCES roasts(id) ON DELETE CASCADE,
    batch TEXT NOT NULL UNIQUE,
    roast_date TEXT NOT NULL,
    green_lot_id TEXT NOT NULL REFERENCES green_lots(id),
    roaster_id TEXT REFERENCES machines(id),
    machine_batch_profile_id TEXT,
    green_in_grams INTEGER,
    roasted_out_grams INTEGER,
    charge_temp_c REAL,
    turning_point_seconds INTEGER,
    turning_point_temp_c REAL,
    dry_end_seconds INTEGER,
    dry_end_temp_c REAL,
    first_crack_temp_c REAL,
    drop_temp_c REAL,
    curve_photo_url TEXT,
    notes TEXT,
    tasting_notes_json TEXT NOT NULL DEFAULT '[]',
    cupping_json TEXT,
    cupping_verdict TEXT NOT NULL DEFAULT 'NOT_YET_CUPPED',
    is_reference INTEGER NOT NULL DEFAULT 0 CHECK (is_reference IN (0, 1)),
    source_classification TEXT NOT NULL,
    plan_snapshot_json TEXT,
    accepted_change_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS empirical_roasts (
    roast_id TEXT PRIMARY KEY REFERENCES roasts(id) ON DELETE CASCADE,
    source_classification TEXT NOT NULL,
    execution TEXT CHECK (execution IS NULL OR execution IN ('CLEAN', 'STALLED')),
    corrections_json TEXT NOT NULL DEFAULT '[]',
    technical_json TEXT,
    descriptive_json TEXT,
    preference_json TEXT
  );

  CREATE TABLE IF NOT EXISTS roast_work_items (
    id TEXT PRIMARY KEY,
    roast_id TEXT NOT NULL UNIQUE REFERENCES roasts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    status TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS roast_core_list
    ON roast_core(roast_date DESC, batch DESC, roast_id);
  CREATE INDEX IF NOT EXISTS roast_core_lot_profile
    ON roast_core(green_lot_id, machine_batch_profile_id, roast_date);

  CREATE TRIGGER IF NOT EXISTS roast_plan_snapshot_immutable
    BEFORE UPDATE OF plan_snapshot_json ON roast_core
    WHEN OLD.plan_snapshot_json IS NOT NEW.plan_snapshot_json
    BEGIN SELECT RAISE(ABORT, 'accepted roast plan snapshots are immutable'); END;

  CREATE TRIGGER IF NOT EXISTS roast_status_updates_work_item
    AFTER UPDATE OF status ON roasts
    WHEN EXISTS (SELECT 1 FROM roast_core WHERE roast_id = NEW.id)
    BEGIN
      DELETE FROM roast_work_items WHERE roast_id = NEW.id;
      INSERT INTO roast_work_items (id, roast_id, kind, status)
      SELECT 'work-' || NEW.id, NEW.id,
        CASE NEW.status
          WHEN 'DRAFT' THEN 'ADD_DETAILS'
          WHEN 'RESTING' THEN 'WAIT'
          WHEN 'READY' THEN 'CUP_NOW'
        END,
        'PENDING'
      WHERE NEW.status IN ('DRAFT', 'RESTING', 'READY');
    END;
`;

const slugify = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

interface CoreRow {
  roast_id: string;
  status: RoastDetailRest["status"];
  batch: string;
  roast_date: string;
  green_lot_id: string;
  lot_name: string;
  lot_slug: string;
  origin: string | null;
  process: string | null;
  process_slug: string | null;
  roaster_id: string | null;
  roaster_name: string | null;
  machine_batch_profile_id: string | null;
  green_in_grams: number | null;
  roasted_out_grams: number | null;
  charge_temp_c: number | null;
  turning_point_seconds: number | null;
  turning_point_temp_c: number | null;
  dry_end_seconds: number | null;
  dry_end_temp_c: number | null;
  first_crack_temp_c: number | null;
  drop_temp_c: number | null;
  curve_photo_url: string | null;
  notes: string | null;
  tasting_notes_json: string;
  cupping_json: string | null;
  cupping_verdict: RoastDetailRest["cuppingVerdict"];
  is_reference: number;
  source_classification: RoastDetailRest["sourceClassification"];
  plan_snapshot_json: string | null;
  accepted_change_json: string | null;
  execution: RoastDetailRest["execution"];
}

interface EventRow {
  id: string;
  roast_id: string;
  milestone: string;
  at_seconds: number | null;
  occurred_at: string | null;
  recorded_at: string;
  capture_source: string;
  initial_capture_source: string;
  corrected_at: string | null;
  retracted_at: string | null;
  observations_json: string;
  abort_reason: string | null;
  note: string | null;
}

export interface CoreLotSeed {
  id: string;
  name: string;
  slug?: string;
  origin?: string | null;
  process?: string | null;
  processSlug?: string | null;
  remainingGrams: number;
  densityGramsPerLitre?: number | null;
  moisturePct?: number | null;
}

export interface CoreMachineSeed {
  id: string;
  name: string;
  active?: boolean;
}

/**
 * One row of the catalogue read. `configKey` is what authored configuration and
 * batch profiles are filed under; `name` is only what it is called on screen.
 */
export interface CoreMachineRow {
  id: string;
  name: string;
  active: boolean;
  lastUsedAt: string | null;
  configKey: string | null;
  typeText: string | null;
  roastCount: number;
}

export type CreateFailpoint = "AFTER_ROAST" | "AFTER_PLAN" | "AFTER_SIDE_EFFECT";

const decodeCursor = (cursor: string | undefined): number => {
  if (!cursor) return 0;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

/**
 * Durable core-roast repository. Creation is the transaction boundary for the
 * roast, immutable accepted plan, inventory/machine effects and work item.
 */
export class SqliteCoreRoastRepository {
  readonly #database: DatabaseSync;

  constructor(path: string) {
    this.#database = new DatabaseSync(path);
    this.#database.exec(MIGRATION);
    this.#addMachineCatalogueColumns();
  }

  /**
   * `CREATE TABLE IF NOT EXISTS` does nothing to a table that already exists,
   * so a database created before the catalogue became editable would keep the
   * old four-column `machines` and fail every read below. The columns are added
   * in the same order the D1 migration adds them, which is what keeps the two
   * schemas byte-identical to the parity test.
   */
  #addMachineCatalogueColumns(): void {
    const existing = new Set(
      (this.#database.prepare("PRAGMA table_info(machines)").all() as unknown as {
        name: string;
      }[]).map((column) => column.name),
    );
    if (!existing.has("config_key")) {
      this.#database.exec("ALTER TABLE machines ADD COLUMN config_key TEXT");
      // Every machine that predates the column IS an authored one, and its name
      // is the key its configuration and profiles are already filed under.
      this.#database.exec("UPDATE machines SET config_key = name");
    }
    if (!existing.has("type_text"))
      this.#database.exec("ALTER TABLE machines ADD COLUMN type_text TEXT");
  }

  close(): void {
    this.#database.close();
  }

  putLot(lot: CoreLotSeed): void {
    this.#database.prepare(`
      INSERT INTO green_lots (
        id, name, slug, origin, process, process_slug, remaining_grams,
        density_grams_per_litre, moisture_pct
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name, slug = excluded.slug, origin = excluded.origin,
        process = excluded.process, process_slug = excluded.process_slug,
        remaining_grams = excluded.remaining_grams,
        density_grams_per_litre = excluded.density_grams_per_litre,
        moisture_pct = excluded.moisture_pct
    `).run(
      lot.id,
      lot.name,
      lot.slug ?? slugify(lot.name),
      lot.origin ?? null,
      lot.process ?? null,
      lot.processSlug ?? (lot.process ? slugify(lot.process) : null),
      lot.remainingGrams,
      lot.densityGramsPerLitre ?? null,
      lot.moisturePct ?? null,
    );
  }

  /**
   * Seeding an AUTHORED machine, so the seed name is also its configuration
   * key.
   *
   * ON CONFLICT DO NOTHING, now that the catalogue is editable: seeding runs on
   * every boot, and it used to overwrite `name` and `active` each time. A
   * machine you renamed or retired would come back with its authored name and
   * un-retired the next time the process started — the same shape of bug the
   * profile seed already guards against with INSERT OR IGNORE.
   */
  putMachine(machine: CoreMachineSeed): void {
    this.#database.prepare(`
      INSERT INTO machines (id, name, active, last_used_at, config_key, type_text)
      VALUES (?, ?, ?, NULL, ?, NULL)
      ON CONFLICT(id) DO NOTHING
    `).run(
      machine.id,
      machine.name,
      machine.active === false ? 0 : 1,
      machine.name,
    );
  }

  /* -- The catalogue, as something you can maintain ------------------------ */

  /**
   * Add a machine.
   *
   * No `config_key`: nothing authored describes it, so it has no traits, no
   * channels and no first-roast heuristic. It logs roasts. Saying so by leaving
   * the key null is better than inventing a configuration for it.
   */
  createMachine(input: { id: string; name: string; typeText: string | null }): void {
    this.#database.prepare(`
      INSERT INTO machines (id, name, active, last_used_at, config_key, type_text)
      VALUES (?, ?, 1, NULL, NULL, ?)
    `).run(input.id, input.name, input.typeText);
  }

  /** Rename, re-describe, retire or restore. Omitted fields are left alone. */
  updateMachine(
    id: string,
    changes: { name?: string; typeText?: string | null; active?: boolean },
  ): void {
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    if (changes.name !== undefined) {
      sets.push("name = ?");
      values.push(changes.name);
    }
    if (changes.typeText !== undefined) {
      sets.push("type_text = ?");
      values.push(changes.typeText);
    }
    if (changes.active !== undefined) {
      sets.push("active = ?");
      values.push(changes.active ? 1 : 0);
    }
    if (sets.length === 0) return;
    values.push(id);
    const changed = this.#database
      .prepare(`UPDATE machines SET ${sets.join(", ")} WHERE id = ?`)
      .run(...values);
    if (changed.changes !== 1) throw new Error(`No machine ${id}.`);
  }

  /** Delete only an unconfigured, unused machine somebody added by hand. */
  deleteMachine(id: string): void {
    const machine = this.#database
      .prepare("SELECT config_key FROM machines WHERE id = ?")
      .get(id) as { config_key: string | null } | undefined;
    if (!machine) throw new Error(`No machine ${id}.`);

    // An authored key owns durable configuration, including profiles and their
    // revision/calibration history. Those tables intentionally do not cascade
    // from the editable catalogue. Removing the catalogue row would orphan the
    // ownership in the domain even when no roast has been logged yet.
    if (machine.config_key !== null)
      throw new Error(
        "This authored roaster owns durable machine configuration. Retire it instead of deleting it.",
      );

    const used = this.#database
      .prepare("SELECT COUNT(*) AS n FROM roast_core WHERE roaster_id = ?")
      .get(id) as { n: number };
    if (used.n > 0)
      throw new Error(
        "This roaster is attached to logged roasts. Retire it instead of deleting it.",
      );
    const changed = this.#database
      .prepare("DELETE FROM machines WHERE id = ?")
      .run(id);
    if (changed.changes !== 1) throw new Error(`No machine ${id}.`);
  }

  context(): RoastContext {
    const count = this.#database.prepare("SELECT COUNT(*) AS n FROM roast_core").get() as { n: number };
    const lots = this.#database.prepare(`
      SELECT id, name, slug, origin, process, process_slug, remaining_grams
        FROM green_lots ORDER BY name, id
    `).all() as unknown as Array<{
      id: string; name: string; slug: string; origin: string | null;
      process: string | null; process_slug: string | null; remaining_grams: number;
    }>;
    const machines = this.#database.prepare(`
      SELECT id, name, active FROM machines ORDER BY name, id
    `).all() as unknown as Array<{ id: string; name: string; active: number }>;
    return RoastContextSchema.parse({
      nextBatch: String(count.n + 1).padStart(2, "0"),
      lots: lots.map((lot) => ({
        id: lot.id, name: lot.name, slug: lot.slug, origin: lot.origin,
        process: lot.process, processSlug: lot.process_slug,
        remainingGrams: lot.remaining_grams,
      })),
      machines: machines.map((machine) => ({
        id: machine.id, name: machine.name, active: machine.active === 1,
      })),
    });
  }

  create(raw: CreateRoastRequest, failpoint?: CreateFailpoint): CreateRoastResponse {
    const input = CreateRoastRequestSchema.parse(raw);
    const now = new Date().toISOString();
    const roastId = `roast-${crypto.randomUUID().slice(0, 8)}`;
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      let lotId = input.greenLotId;
      if (lotId === null) {
        const name = input.newLotName!.trim();
        const slug = slugify(name);
        const existing = this.#database.prepare(
          "SELECT id FROM green_lots WHERE lower(name) = lower(?)",
        ).get(name) as { id: string } | undefined;
        lotId = existing?.id ?? `lot-${slug}`;
        if (!existing)
          this.#database.prepare(`
            INSERT INTO green_lots (
              id, name, slug, origin, process, process_slug, remaining_grams,
              density_grams_per_litre, moisture_pct
            ) VALUES (?, ?, ?, NULL, NULL, NULL, 0, NULL, NULL)
          `).run(lotId, name, slug);
      }
      const lot = this.#database.prepare(
        "SELECT remaining_grams FROM green_lots WHERE id = ?",
      ).get(lotId) as { remaining_grams: number } | undefined;
      if (!lot) throw new Error(`No green lot ${lotId}.`);
      if (input.roasterId !== null) {
        const machine = this.#database.prepare("SELECT id FROM machines WHERE id = ?").get(input.roasterId);
        if (!machine) throw new Error(`No machine ${input.roasterId}.`);
      }

      const count = this.#database.prepare("SELECT COUNT(*) AS n FROM roast_core").get() as { n: number };
      const batch = String(count.n + 1).padStart(2, "0");
      this.#database.prepare("INSERT INTO roasts (id, status) VALUES (?, 'DRAFT')").run(roastId);
      if (failpoint === "AFTER_ROAST") throw new Error("Injected create failure after roast.");

      this.#database.prepare(`
        INSERT INTO roast_core (
          roast_id, batch, roast_date, green_lot_id, roaster_id,
          machine_batch_profile_id, green_in_grams, curve_photo_url,
          source_classification, plan_snapshot_json, accepted_change_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'REAL_ARTIFACT', ?, ?, ?)
      `).run(
        roastId, batch, input.roastDate, lotId, input.roasterId,
        input.machineBatchProfileId, input.greenInGrams, input.curvePhotoUrl,
        input.plan ? JSON.stringify(input.plan) : null,
        input.plan ? JSON.stringify(input.plan.resolution.appliedChange) : null,
        now,
      );
      if (failpoint === "AFTER_PLAN") throw new Error("Injected create failure after plan.");

      this.#database.prepare(`
        INSERT INTO empirical_roasts (
          roast_id, source_classification, execution, corrections_json
        ) VALUES (?, 'REAL_ARTIFACT', NULL, '[]')
      `).run(roastId);
      const used = input.greenInGrams ?? 0;
      this.#database.prepare(
        "UPDATE green_lots SET remaining_grams = max(0, remaining_grams - ?) WHERE id = ?",
      ).run(used, lotId);
      if (input.roasterId !== null)
        this.#database.prepare("UPDATE machines SET last_used_at = ? WHERE id = ?")
          .run(now, input.roasterId);
      const workItemId = `work-${roastId}`;
      this.#database.prepare(`
        INSERT INTO roast_work_items (id, roast_id, kind, status)
        VALUES (?, ?, 'ADD_DETAILS', 'PENDING')
      `).run(workItemId, roastId);
      if (failpoint === "AFTER_SIDE_EFFECT") throw new Error("Injected create failure after side effect.");
      this.#database.exec("COMMIT");

      const detail = this.detail(roastId)!;
      const affectedLot = this.#database.prepare(
        "SELECT remaining_grams FROM green_lots WHERE id = ?",
      ).get(lotId) as { remaining_grams: number };
      return CreateRoastResponseSchema.parse({
        roast: detail,
        affected: {
          greenLotRemainingGrams: affectedLot.remaining_grams,
          machineLastUsedAt: input.roasterId === null ? null : now,
          removedWorkItemId: null,
          createdWorkItemId: workItemId,
        },
      });
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  patch(roastId: string, raw: PatchRoastRequest): RoastDetailRest {
    const patch = PatchRoastRequestSchema.parse(raw);
    const before = this.#coreRow(roastId);
    if (!before) throw new Error(`No roast ${roastId}.`);
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const columns: Record<keyof PatchRoastRequest, string> = {
        greenLotId: "green_lot_id", roasterId: "roaster_id",
        machineBatchProfileId: "machine_batch_profile_id", roastDate: "roast_date",
        status: "status", greenInGrams: "green_in_grams",
        roastedOutGrams: "roasted_out_grams", chargeTempC: "charge_temp_c",
        turningPointSeconds: "turning_point_seconds", turningPointTempC: "turning_point_temp_c",
        dryEndSeconds: "dry_end_seconds", dryEndTempC: "dry_end_temp_c",
        firstCrackTempC: "first_crack_temp_c", dropTempC: "drop_temp_c",
        curvePhotoUrl: "curve_photo_url", notes: "notes",
      };
      for (const [key, value] of Object.entries(patch) as Array<
        [keyof PatchRoastRequest, string | number | null]
      >) {
        if (key === "status")
          this.#database.prepare("UPDATE roasts SET status = ? WHERE id = ?").run(value, roastId);
        else
          this.#database.prepare(`UPDATE roast_core SET ${columns[key]} = ? WHERE roast_id = ?`)
            .run(value, roastId);
      }
      if (patch.roasterId !== undefined && patch.roasterId !== null)
        this.#database.prepare("UPDATE machines SET last_used_at = ? WHERE id = ?")
          .run(new Date().toISOString(), patch.roasterId);
      const afterLotId = patch.greenLotId ?? before.green_lot_id;
      const beforeWeight = before.green_in_grams ?? 0;
      const afterWeight = "greenInGrams" in patch ? patch.greenInGrams ?? 0 : beforeWeight;
      if (afterLotId !== before.green_lot_id) {
        this.#database.prepare("UPDATE green_lots SET remaining_grams = remaining_grams + ? WHERE id = ?")
          .run(beforeWeight, before.green_lot_id);
        this.#database.prepare("UPDATE green_lots SET remaining_grams = max(0, remaining_grams - ?) WHERE id = ?")
          .run(afterWeight, afterLotId);
      } else if (afterWeight !== beforeWeight) {
        this.#database.prepare("UPDATE green_lots SET remaining_grams = max(0, remaining_grams - ?) WHERE id = ?")
          .run(afterWeight - beforeWeight, afterLotId);
      }
      this.#database.exec("COMMIT");
      return this.detail(roastId)!;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  detail(roastId: string): RoastDetailRest | null {
    const row = this.#coreRow(roastId);
    if (!row) return null;
    const events = this.#events([roastId]).get(roastId) ?? [];
    const siblings = this.#rows(
      this.#allCoreRows().filter((candidate) =>
        candidate.green_lot_id === row.green_lot_id && candidate.roast_id !== roastId),
      this.#eventsForAll(),
    );
    const base = this.#row(row, events);
    return RoastDetailRestSchema.parse({
      ...base,
      turningPointTempC: row.turning_point_temp_c,
      dryEndTempC: row.dry_end_temp_c,
      firstCrackTempC: row.first_crack_temp_c,
      dropTempC: row.drop_temp_c,
      plannedGreenInGrams: null,
      execution: row.execution,
      savedPlan: row.plan_snapshot_json === null
        ? null
        : AcceptedRoastPlanSnapshotSchema.parse(JSON.parse(row.plan_snapshot_json)),
      plan: null,
      curvePhotoUrl: row.curve_photo_url,
      notes: row.notes,
      tastingNotes: JSON.parse(row.tasting_notes_json) as unknown,
      cupping: row.cupping_json === null ? null : JSON.parse(row.cupping_json),
      siblings,
    });
  }

  list(raw: RoastListRequest = {}): RoastListResponse {
    const input = RoastListRequestSchema.parse(raw);
    const all = this.#allCoreRows();
    const events = this.#eventsForAll();
    const filter = input.filter;
    let selected = all.filter((row) => {
      const query = filter?.query?.trim().toLowerCase();
      return (!query || `${row.batch} ${row.lot_name} ${row.roaster_name ?? ""}`.toLowerCase().includes(query)) &&
        (!filter?.status?.length || filter.status.includes(row.status)) &&
        (!filter?.lotSlugs?.length || filter.lotSlugs.includes(row.lot_slug)) &&
        (!filter?.processSlugs?.length || (row.process_slug !== null && filter.processSlugs.includes(row.process_slug))) &&
        (!filter?.roasterIds?.length || (row.roaster_id !== null && filter.roasterIds.includes(row.roaster_id))) &&
        (!filter?.origins?.length || (row.origin !== null && filter.origins.includes(slugify(row.origin)))) &&
        (!filter?.batchSizeGrams?.length || (row.green_in_grams !== null && filter.batchSizeGrams.includes(row.green_in_grams))) &&
        (!filter?.roastedFrom || row.roast_date >= filter.roastedFrom) &&
        (!filter?.roastedTo || row.roast_date <= filter.roastedTo);
    });
    const rows = this.#rows(selected, events);
    const direction = input.sort?.direction === "ASC" ? 1 : -1;
    const field = input.sort?.field ?? "ROAST_DATE";
    const value = (row: RoastListRow): string | number => {
      if (field === "BEAN") return row.greenLot.name;
      if (field === "DTR") return row.metrics.dtrPct ?? Number.NEGATIVE_INFINITY;
      if (field === "WEIGHT_LOSS") return row.metrics.weightLossPct ?? Number.NEGATIVE_INFINITY;
      if (field === "SCORE") return row.cupping?.total ?? Number.NEGATIVE_INFINITY;
      return row.roastDate;
    };
    rows.sort((a, b) => {
      const av = value(a); const bv = value(b);
      return (typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv))) * direction;
    });
    const offset = decodeCursor(input.after);
    const first = input.first ?? 25;
    const page = rows.slice(offset, offset + first);
    return RoastListResponseSchema.parse({
      totalCount: rows.length,
      unfilteredCount: all.length,
      pageInfo: {
        hasNextPage: offset + first < rows.length,
        endCursor: offset + first < rows.length ? String(offset + first) : null,
      },
      rows: page,
      facets: this.#facets(all),
    });
  }

  planningRoasts(): readonly PlanningRoastRecord[] {
    const reachedDrop = this.#eventsForAll();
    const empirical = this.#empiricalPlanningFacts();
    return this.#allCoreRows().map((row) => {
      const accepted = row.plan_snapshot_json === null
        ? null
        : AcceptedRoastPlanSnapshotSchema.parse(JSON.parse(row.plan_snapshot_json));
      const resolved = accepted?.resolution.resolvedPlan ?? null;
      return {
        id: row.roast_id,
        batch: row.batch,
        roastDate: row.roast_date,
        greenLotId: row.green_lot_id,
        machineBatchProfileId: row.machine_batch_profile_id,
        cuppingVerdict: row.cupping_verdict,
        isReference: row.is_reference === 1,
        reachedDrop: (reachedDrop.get(row.roast_id) ?? []).some((event) => event.milestone === "DROP"),
        corrections: [],
        advisorState: null,
        acceptedChange: row.accepted_change_json === null ? null : JSON.parse(row.accepted_change_json),
        planSnapshot: accepted && resolved ? {
          decision: {
            heuristicId: accepted.resolution.decision.heuristicId,
            heuristicVersion: accepted.resolution.decision.heuristicVersion,
            machineBatchProfileId: accepted.resolution.machineBatchProfileId,
            profileRevision: accepted.resolution.profileRevision,
            cupGoal: accepted.resolution.cupGoal,
            finalChargeBias: accepted.resolution.decision.finalChargeBias,
            finalEarlyEnergyBias: accepted.resolution.decision.finalEarlyEnergyBias,
            ...(accepted.resolution.decision.batchPrior
              ? { batchPrior: accepted.resolution.decision.batchPrior }
              : {}),
          },
          resolvedPlan: resolved,
        } : null,
        ...(empirical.get(row.roast_id) ?? {}),
      };
    });
  }

  /**
   * The empirical facts planning needs about a roast, read from the record that
   * owns them.
   *
   * `empirical_roasts.source_classification` is the AUTHORITATIVE one — a
   * source attestation updates it, and `roast_core`'s copy is only what was
   * true at creation. Reading the stale copy would let a roast reclassified as
   * an unverified import go on supplying numbers to new plans.
   *
   * A roast with no empirical row at all contributes nothing here, and the
   * planning operation then treats it as UNVERIFIED_HISTORICAL, which is the
   * safe reading of "nobody has said what this is".
   */
  #empiricalPlanningFacts(): Map<
    string,
    { sourceClassification: PlanningRoastRecord["sourceClassification"];
      technicalAssessment: PlanningRoastRecord["technicalAssessment"] }
  > {
    const rows = this.#database.prepare(`
      SELECT roast_id, source_classification, technical_json FROM empirical_roasts
    `).all() as unknown as Array<{
      roast_id: string;
      source_classification: NonNullable<PlanningRoastRecord["sourceClassification"]>;
      technical_json: string | null;
    }>;
    return new Map(rows.map((row) => [row.roast_id, {
      sourceClassification: row.source_classification,
      technicalAssessment: row.technical_json === null
        ? null
        : JSON.parse(row.technical_json) as PlanningRoastRecord["technicalAssessment"],
    }]));
  }

  /**
   * The machine catalogue, with the last time each one ran.
   *
   * `lastUsedAt` is maintained by roast creation, so it is a FACT about the log
   * rather than a preference the client keeps — which is what lets quick entry
   * preselect the drum you were last standing at.
   */
  machines(): readonly CoreMachineRow[] {
    const rows = this.#database.prepare(`
      SELECT m.id, m.name, m.active, m.last_used_at, m.config_key, m.type_text,
             COUNT(c.roast_id) AS roast_count
        FROM machines m
        LEFT JOIN roast_core c ON c.roaster_id = m.id
       GROUP BY m.id, m.name, m.active, m.last_used_at, m.config_key, m.type_text
       ORDER BY m.name, m.id
    `).all() as unknown as Array<{
      id: string; name: string; active: number; last_used_at: string | null;
      config_key: string | null; type_text: string | null; roast_count: number;
    }>;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      active: row.active === 1,
      lastUsedAt: row.last_used_at,
      configKey: row.config_key,
      typeText: row.type_text,
      roastCount: row.roast_count,
    }));
  }

  /**
   * Current work and attention in one bounded read model.
   *
   * Current items come from the durable trigger-maintained table. Attention
   * uses the same full roast row set and one batched event read, so neither the
   * server nor the browser performs a request/query per roast or per lot.
   */
  worklistProjection(): WorklistProjection {
    const current = this.#database.prepare(`
      SELECT w.id, w.kind, c.roast_id, c.batch,
             l.id AS lot_id, l.name AS lot_name
        FROM roast_work_items w
        JOIN roast_core c ON c.roast_id = w.roast_id
        JOIN green_lots l ON l.id = c.green_lot_id
       WHERE w.status = 'PENDING'
       ORDER BY c.roast_date DESC, c.batch DESC
    `).all() as unknown as Array<{
      id: string;
      kind: "ADD_DETAILS" | "WAIT" | "CUP_NOW";
      roast_id: string;
      batch: string;
      lot_id: string;
      lot_name: string;
    }>;

    const notes = {
      ADD_DETAILS: "Logged from the machine · curve numbers still missing",
      WAIT: "Degassing · nothing to do yet",
      CUP_NOW: "Rested · put it on the table",
    } as const;

    const rows = this.#allCoreRows();
    const events = this.#events(rows.map((row) => row.roast_id));
    const cupReferenceRoasts = rows
      .filter(
        (row) =>
          row.is_reference === 1 && row.cupping_verdict === "NOT_YET_CUPPED",
      )
      .map((row) => {
        const derived = deriveRoastMetrics({
          events: events.get(row.roast_id) ?? [],
          greenInGrams: row.green_in_grams,
          roastedOutGrams: row.roasted_out_grams,
          firstCrackTempC: row.first_crack_temp_c,
          dropTempC: row.drop_temp_c,
        });
        return {
          id: row.roast_id,
          batch: row.batch,
          roastDate: row.roast_date,
          dtrPct: derived.metrics.dtrPct,
          execution: row.execution,
          cuppingVerdict: row.cupping_verdict,
          greenLot: { id: row.green_lot_id, name: row.lot_name },
        };
      });

    const missesByLot = new Map<
      string,
      { greenLot: { id: string; name: string }; deltas: number[] }
    >();
    for (const row of rows) {
      if (row.dry_end_seconds == null || row.dry_end_seconds <= 0) continue;
      const accepted = row.plan_snapshot_json === null
        ? null
        : AcceptedRoastPlanSnapshotSchema.parse(JSON.parse(row.plan_snapshot_json));
      const drying = accepted?.resolution.resolvedPlan?.resolvedTargets.dryingSeconds;
      if (drying == null) continue;
      const delta = Math.round(
        row.dry_end_seconds - (drying.min + drying.max) / 2,
      );
      // This is the existing comparison-strip tolerance, applied to the saved
      // accepted target. Missing actuals and missing targets never become zero.
      if (Math.abs(delta) <= DRY_TOLERANCE_SECONDS) continue;
      const entry = missesByLot.get(row.green_lot_id) ?? {
        greenLot: { id: row.green_lot_id, name: row.lot_name },
        deltas: [],
      };
      entry.deltas.push(delta);
      missesByLot.set(row.green_lot_id, entry);
    }

    const recheckTolerance = [...missesByLot.values()]
      .map(({ greenLot, deltas }) => ({
        greenLot,
        missedCount: deltas.length,
        worstDryDeltaSeconds: deltas.reduce((worst, delta) =>
          Math.abs(delta) > Math.abs(worst) ? delta : worst,
        ),
      }))
      .sort((a, b) =>
        a.greenLot.name.localeCompare(b.greenLot.name, undefined, {
          sensitivity: "base",
        }),
      );

    return WorklistProjectionSchema.parse({
      workItems: current.map((item) => ({
        id: item.id,
        kind: item.kind,
        note: notes[item.kind],
        roast: {
          id: item.roast_id,
          batch: item.batch,
          greenLot: { id: item.lot_id, name: item.lot_name },
        },
      })),
      attention: { cupReferenceRoasts, recheckTolerance },
    });
  }

  /** Green lots as PLANNING sees them: the measured properties, nothing else. */
  planningLots(): readonly {
    id: string;
    name: string;
    process: string | null;
    densityGramsPerLitre: number | null;
    moisturePct: number | null;
  }[] {
    const rows = this.#database.prepare(`
      SELECT id, name, process, density_grams_per_litre, moisture_pct
        FROM green_lots ORDER BY name, id
    `).all() as unknown as Array<{
      id: string; name: string; process: string | null;
      density_grams_per_litre: number | null; moisture_pct: number | null;
    }>;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      process: row.process,
      densityGramsPerLitre: row.density_grams_per_litre,
      moisturePct: row.moisture_pct,
    }));
  }

  countRoasts(): number {
    return (this.#database.prepare("SELECT COUNT(*) AS n FROM roast_core").get() as { n: number }).n;
  }

  /** Existing cupping/reference workflows own this state; core reads project it. */
  /**
   * Record a tasting: the score, its outcomes, the notes, and CUPPED.
   *
   * Approval and reference are deliberately NOT here. What the cup tasted of
   * and whether the roast is worth repeating are different claims, and deriving
   * the second from the first is how a lot ends up with a reference nobody
   * chose. `setApprovalReference` is the other half, called only when the
   * operator says so.
   */
  recordCupping(
    roastId: string,
    input: {
      cupping: Record<string, unknown>;
      notes: string | null;
      tastingNotes: readonly string[];
    },
  ): RoastDetailRest {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const changed = this.#database.prepare(`
        UPDATE roast_core
           SET cupping_json = ?, notes = ?, tasting_notes_json = ?
         WHERE roast_id = ?
      `).run(
        JSON.stringify(input.cupping),
        input.notes,
        JSON.stringify([...input.tastingNotes]),
        roastId,
      );
      if (changed.changes !== 1) throw new Error(`No roast ${roastId}.`);
      this.#database
        .prepare("UPDATE roasts SET status = 'CUPPED' WHERE id = ?")
        .run(roastId);
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
    return this.detail(roastId)!;
  }

  /**
   * The explicit act: worth repeating, and whether this is THE reference.
   *
   * A lot has ONE reference. Promoting a roast clears whatever held the title
   * before it, in the same transaction — two references for one coffee would
   * make the plan a roaster gets depend on row order, which is not a choice
   * anybody made.
   */
  setApprovalReference(
    roastId: string,
    cuppingVerdict: "NOT_YET_CUPPED" | "APPROVED" | "REJECTED",
    isReference: boolean,
  ): void {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const row = this.#database
        .prepare("SELECT green_lot_id FROM roast_core WHERE roast_id = ?")
        .get(roastId) as { green_lot_id: string } | undefined;
      if (!row) throw new Error(`No roast ${roastId}.`);
      if (isReference)
        this.#database
          .prepare(`
            UPDATE roast_core SET is_reference = 0
             WHERE green_lot_id = ? AND roast_id <> ?
          `)
          .run(row.green_lot_id, roastId);
      this.#database.prepare(`
        UPDATE roast_core SET cupping_verdict = ?, is_reference = ? WHERE roast_id = ?
      `).run(cuppingVerdict, isReference ? 1 : 0, roastId);
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  /** Everything already written down, for the sheet's type-to-find box. */
  tastingNoteVocabulary(): string[] {
    const rows = this.#database
      .prepare("SELECT tasting_notes_json FROM roast_core")
      .all() as unknown as { tasting_notes_json: string }[];
    const used = rows.flatMap(
      (row) => JSON.parse(row.tasting_notes_json) as string[],
    );
    return [...new Set(used)].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" }),
    );
  }

  #coreRow(id: string): CoreRow | null {
    return this.#database.prepare(`${this.#selectCore()} WHERE c.roast_id = ?`).get(id) as CoreRow | undefined ?? null;
  }

  #allCoreRows(): CoreRow[] {
    return this.#database.prepare(`${this.#selectCore()} ORDER BY c.roast_date DESC, c.batch DESC`)
      .all() as unknown as CoreRow[];
  }

  #selectCore(): string {
    return `SELECT c.*, r.status, l.name AS lot_name, l.slug AS lot_slug,
      l.origin, l.process, l.process_slug,
      m.name AS roaster_name, e.execution
      FROM roast_core c JOIN roasts r ON r.id = c.roast_id
      JOIN green_lots l ON l.id = c.green_lot_id
      LEFT JOIN machines m ON m.id = c.roaster_id
      LEFT JOIN empirical_roasts e ON e.roast_id = c.roast_id`;
  }

  #eventsForAll(): Map<string, RoastEvent[]> {
    return this.#events(this.#allCoreRows().map((row) => row.roast_id));
  }

  #events(roastIds: readonly string[]): Map<string, RoastEvent[]> {
    const grouped = new Map<string, RoastEvent[]>();
    if (roastIds.length === 0) return grouped;
    const exists = this.#database.prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'roast_events'",
    ).get();
    if (!exists) return grouped;
    const placeholders = roastIds.map(() => "?").join(", ");
    const rows = this.#database.prepare(`
      SELECT id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
             capture_source, initial_capture_source, corrected_at, retracted_at,
             observations_json, abort_reason, note
        FROM roast_events WHERE roast_id IN (${placeholders})
    `).all(...roastIds) as unknown as EventRow[];
    for (const row of rows) {
      const event = RoastEventSchema.parse({
        id: row.id, roastId: row.roast_id, milestone: row.milestone,
        atSeconds: row.at_seconds, occurredAt: row.occurred_at,
        recordedAt: row.recorded_at, captureSource: row.capture_source,
        initialCaptureSource: row.initial_capture_source,
        correctedAt: row.corrected_at, retractedAt: row.retracted_at,
        observations: JSON.parse(row.observations_json), abortReason: row.abort_reason,
        note: row.note,
      });
      const current = grouped.get(row.roast_id) ?? [];
      current.push(event);
      grouped.set(row.roast_id, current);
    }
    return grouped;
  }

  #row(row: CoreRow, events: readonly RoastEvent[]): RoastListRow {
    const derived = deriveRoastMetrics({
      events,
      greenInGrams: row.green_in_grams,
      roastedOutGrams: row.roasted_out_grams,
      firstCrackTempC: row.first_crack_temp_c,
      dropTempC: row.drop_temp_c,
    });
    return {
      id: row.roast_id, batch: row.batch, roastDate: row.roast_date,
      status: row.status,
      greenLot: {
        id: row.green_lot_id, name: row.lot_name, slug: row.lot_slug,
        origin: row.origin, process: row.process, processSlug: row.process_slug,
      },
      roaster: row.roaster_id === null ? null : { id: row.roaster_id, name: row.roaster_name! },
      machineBatchProfileId: row.machine_batch_profile_id,
      greenInGrams: row.green_in_grams, roastedOutGrams: row.roasted_out_grams,
      turningPointSeconds: row.turning_point_seconds,
      dryEndSeconds: row.dry_end_seconds, chargeTempC: row.charge_temp_c,
      timing: derived.timing, metrics: derived.metrics,
      sourceClassification: row.source_classification,
      cupping: row.cupping_json === null ? null : {
        total: (JSON.parse(row.cupping_json) as { total: number }).total,
      },
      cuppingVerdict: row.cupping_verdict,
      isReference: row.is_reference === 1,
    };
  }

  #rows(rows: readonly CoreRow[], events: ReadonlyMap<string, RoastEvent[]>): RoastListRow[] {
    return rows.map((row) => this.#row(row, events.get(row.roast_id) ?? []));
  }

  #facets(rows: readonly CoreRow[]): RoastListResponse["facets"] {
    const facet = (values: readonly { value: string; label: string }[]) => {
      const counts = new Map<string, { label: string; count: number }>();
      for (const item of values) {
        const prior = counts.get(item.value);
        counts.set(item.value, { label: item.label, count: (prior?.count ?? 0) + 1 });
      }
      return [...counts].map(([value, item]) => ({ value, ...item }))
        .sort((a, b) => a.label.localeCompare(b.label));
    };
    return {
      lots: facet(rows.map((row) => ({ value: row.lot_slug, label: row.lot_name }))),
      processes: facet(rows.flatMap((row) => row.process_slug && row.process
        ? [{ value: row.process_slug, label: row.process }] : [])),
      roasters: facet(rows.flatMap((row) => row.roaster_id && row.roaster_name
        ? [{ value: row.roaster_id, label: row.roaster_name }] : [])),
      origins: facet(rows.flatMap((row) => row.origin
        ? [{ value: slugify(row.origin), label: row.origin }] : [])),
      batchSizes: facet(rows.flatMap((row) => row.green_in_grams === null
        ? [] : [{ value: String(row.green_in_grams), label: `${row.green_in_grams} g` }])),
      statuses: facet(rows.map((row) => ({ value: row.status, label: row.status }))),
    };
  }
}
