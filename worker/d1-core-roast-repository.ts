import { deriveRoastMetrics } from "../src/entities/roast/derived-metrics";
import { DRY_TOLERANCE_SECONDS } from "../src/features/roasts/lib/comparison-strip";
import type { PlanningRoastRecord } from "../src/features/roasts/lib/resolve-plan-operation";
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
} from "../src/shared/api/contracts";
import { all, first, guard, run, statement } from "./d1";

const slugify = (value: string): string =>
  value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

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

/** See the local repository: `configKey` is authored identity, `name` is display. */
export interface CoreMachineRow {
  id: string;
  name: string;
  active: boolean;
  lastUsedAt: string | null;
  configKey: string | null;
  typeText: string | null;
  roastCount: number;
}

const SELECT_CORE = `SELECT c.*, r.status, l.name AS lot_name, l.slug AS lot_slug,
  l.origin, l.process, l.process_slug, m.name AS roaster_name, e.execution
  FROM roast_core c JOIN roasts r ON r.id = c.roast_id
  JOIN green_lots l ON l.id = c.green_lot_id
  LEFT JOIN machines m ON m.id = c.roaster_id
  LEFT JOIN empirical_roasts e ON e.roast_id = c.roast_id`;

const decodeCursor = (cursor: string | undefined): number => {
  if (!cursor) return 0;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

export class D1CoreRoastRepository {
  constructor(private readonly db: D1Database) {}

  close(): void {}

  async putLot(lot: CoreLotSeed): Promise<void> {
    await run(this.db, `
      INSERT INTO green_lots (
        id, name, slug, origin, process, process_slug, remaining_grams,
        density_grams_per_litre, moisture_pct
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name, slug = excluded.slug, origin = excluded.origin,
        process = excluded.process, process_slug = excluded.process_slug,
        remaining_grams = excluded.remaining_grams,
        density_grams_per_litre = excluded.density_grams_per_litre,
        moisture_pct = excluded.moisture_pct`,
      lot.id, lot.name, lot.slug ?? slugify(lot.name), lot.origin ?? null,
      lot.process ?? null, lot.processSlug ?? (lot.process ? slugify(lot.process) : null),
      lot.remainingGrams, lot.densityGramsPerLitre ?? null, lot.moisturePct ?? null);
  }

  /**
   * ON CONFLICT DO NOTHING, mirroring the local repository: seeding runs on
   * every worker boot, and the catalogue is editable — a machine you renamed or
   * retired must not come back as its authored self.
   */
  async putMachine(machine: CoreMachineSeed): Promise<void> {
    await run(this.db, `
      INSERT INTO machines (id, name, active, last_used_at, config_key, type_text)
      VALUES (?, ?, ?, NULL, ?, NULL)
      ON CONFLICT(id) DO NOTHING`,
      machine.id, machine.name, machine.active === false ? 0 : 1, machine.name);
  }

  async createMachine(input: {
    id: string; name: string; typeText: string | null;
  }): Promise<void> {
    await run(this.db, `
      INSERT INTO machines (id, name, active, last_used_at, config_key, type_text)
      VALUES (?, ?, 1, NULL, NULL, ?)`,
      input.id, input.name, input.typeText);
  }

  async updateMachine(
    id: string,
    changes: { name?: string; typeText?: string | null; active?: boolean },
  ): Promise<void> {
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    if (changes.name !== undefined) { sets.push("name = ?"); values.push(changes.name); }
    if (changes.typeText !== undefined) { sets.push("type_text = ?"); values.push(changes.typeText); }
    if (changes.active !== undefined) { sets.push("active = ?"); values.push(changes.active ? 1 : 0); }
    if (sets.length === 0) return;
    const changed = await run(
      this.db, `UPDATE machines SET ${sets.join(", ")} WHERE id = ?`, ...values, id,
    );
    if (changed.meta.changes !== 1) throw new Error(`No machine ${id}.`);
  }

  /** Delete only an unconfigured, unused machine somebody added by hand. */
  async deleteMachine(id: string): Promise<void> {
    const machine = await first<{ config_key: string | null }>(
      this.db, "SELECT config_key FROM machines WHERE id = ?", id,
    );
    if (!machine) throw new Error(`No machine ${id}.`);
    if (machine.config_key !== null)
      throw new Error(
        "This authored roaster owns durable machine configuration. Retire it instead of deleting it.",
      );

    const used = await first<{ n: number }>(
      this.db, "SELECT COUNT(*) AS n FROM roast_core WHERE roaster_id = ?", id,
    );
    if ((used?.n ?? 0) > 0)
      throw new Error(
        "This roaster is attached to logged roasts. Retire it instead of deleting it.",
      );
    const changed = await run(this.db, "DELETE FROM machines WHERE id = ?", id);
    // D1 counts the rows a cascade removes too, so only zero means nothing was there.
    if (changed.meta.changes === 0) throw new Error(`No machine ${id}.`);
  }

  async context(): Promise<RoastContext> {
    const [count, lots, machines] = await Promise.all([
      first<{ n: number }>(this.db, "SELECT COUNT(*) AS n FROM roast_core"),
      all<{
        id: string; name: string; slug: string; origin: string | null;
        process: string | null; process_slug: string | null; remaining_grams: number;
      }>(this.db, `SELECT id, name, slug, origin, process, process_slug, remaining_grams
                     FROM green_lots ORDER BY name, id`),
      all<{ id: string; name: string; active: number }>(
        this.db, "SELECT id, name, active FROM machines ORDER BY name, id",
      ),
    ]);
    return RoastContextSchema.parse({
      nextBatch: String((count?.n ?? 0) + 1).padStart(2, "0"),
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

  async create(raw: CreateRoastRequest): Promise<CreateRoastResponse> {
    const input = CreateRoastRequestSchema.parse(raw);
    const now = new Date().toISOString();
    const roastId = `roast-${crypto.randomUUID().slice(0, 8)}`;
    let lotId = input.greenLotId;
    const writes: D1PreparedStatement[] = [];
    if (lotId === null) {
      const name = input.newLotName!.trim();
      const existing = await first<{ id: string }>(
        this.db,
        "SELECT id FROM green_lots WHERE lower(name) = lower(?)",
        name,
      );
      lotId = existing?.id ?? `lot-${slugify(name)}`;
      if (!existing)
        writes.push(statement(this.db, `
          INSERT OR IGNORE INTO green_lots (
            id, name, slug, origin, process, process_slug, remaining_grams,
            density_grams_per_litre, moisture_pct
          ) VALUES (?, ?, ?, NULL, NULL, NULL, 0, NULL, NULL)`,
          lotId, name, slugify(name)));
    }
    const guardId = `create-${crypto.randomUUID()}`;
    const [assertInputs, removeGuard] = guard(
      this.db,
      guardId,
      `EXISTS (SELECT 1 FROM green_lots WHERE id = ?)
       AND (? IS NULL OR EXISTS (SELECT 1 FROM machines WHERE id = ?))`,
      lotId,
      input.roasterId,
      input.roasterId,
    );
    writes.push(
      assertInputs,
      statement(this.db, "INSERT INTO roasts (id, status) VALUES (?, 'DRAFT')", roastId),
      statement(this.db, `
        INSERT INTO roast_core (
          roast_id, batch, roast_date, green_lot_id, roaster_id,
          machine_batch_profile_id, green_in_grams, curve_photo_url,
          source_classification, plan_snapshot_json, accepted_change_json, created_at
        ) VALUES (
          ?, printf('%02d', (SELECT COUNT(*) + 1 FROM roast_core)), ?, ?, ?, ?, ?, ?,
          'REAL_ARTIFACT', ?, ?, ?
        )`,
        roastId, input.roastDate, lotId, input.roasterId,
        input.machineBatchProfileId, input.greenInGrams, input.curvePhotoUrl,
        input.plan ? JSON.stringify(input.plan) : null,
        input.plan ? JSON.stringify(input.plan.resolution.appliedChange) : null,
        now),
      statement(this.db, `INSERT INTO empirical_roasts
        (roast_id, source_classification, execution, corrections_json)
        VALUES (?, 'REAL_ARTIFACT', NULL, '[]')`, roastId),
      statement(this.db, `UPDATE green_lots
        SET remaining_grams = max(0, remaining_grams - ?) WHERE id = ?`,
        input.greenInGrams ?? 0, lotId),
    );
    if (input.roasterId !== null)
      writes.push(statement(this.db, "UPDATE machines SET last_used_at = ? WHERE id = ?", now, input.roasterId));
    const workItemId = `work-${roastId}`;
    writes.push(
      statement(this.db, `INSERT INTO roast_work_items (id, roast_id, kind, status)
        VALUES (?, ?, 'ADD_DETAILS', 'PENDING')`, workItemId, roastId),
      removeGuard,
    );
    await this.db.batch(writes);
    const [detail, affectedLot] = await Promise.all([
      this.detail(roastId),
      first<{ remaining_grams: number }>(
        this.db,
        "SELECT remaining_grams FROM green_lots WHERE id = ?",
        lotId,
      ),
    ]);
    return CreateRoastResponseSchema.parse({
      roast: detail,
      affected: {
        greenLotRemainingGrams: affectedLot!.remaining_grams,
        machineLastUsedAt: input.roasterId === null ? null : now,
        removedWorkItemId: null,
        createdWorkItemId: workItemId,
      },
    });
  }

  async patch(roastId: string, raw: PatchRoastRequest): Promise<RoastDetailRest> {
    const patch = PatchRoastRequestSchema.parse(raw);
    const guardId = `patch-${crypto.randomUUID()}`;
    const [assertRoast, removeGuard] = guard(
      this.db, guardId,
      "EXISTS (SELECT 1 FROM roast_core WHERE roast_id = ?)", roastId,
    );
    const writes: D1PreparedStatement[] = [assertRoast];
    const changesLot = patch.greenLotId !== undefined;
    const changesWeight = patch.greenInGrams !== undefined;
    if (changesLot) {
      writes.push(
        statement(this.db, `UPDATE green_lots
          SET remaining_grams = remaining_grams + COALESCE(
            (SELECT green_in_grams FROM roast_core WHERE roast_id = ?), 0)
          WHERE id = (SELECT green_lot_id FROM roast_core WHERE roast_id = ?)`, roastId, roastId),
        statement(this.db, `UPDATE green_lots SET remaining_grams = max(0, remaining_grams - COALESCE(
          ?, (SELECT green_in_grams FROM roast_core WHERE roast_id = ?), 0))
          WHERE id = ?`, patch.greenInGrams === undefined ? null : patch.greenInGrams ?? 0,
          roastId, patch.greenLotId),
      );
    } else if (changesWeight) {
      writes.push(statement(this.db, `UPDATE green_lots SET remaining_grams = max(
          0, remaining_grams - (? - COALESCE(
            (SELECT green_in_grams FROM roast_core WHERE roast_id = ?), 0
          )))
        WHERE id = (SELECT green_lot_id FROM roast_core WHERE roast_id = ?)`,
        patch.greenInGrams ?? 0, roastId, roastId));
    }
    const columns: Record<keyof PatchRoastRequest, string> = {
      greenLotId: "green_lot_id", roasterId: "roaster_id",
      machineBatchProfileId: "machine_batch_profile_id", roastDate: "roast_date",
      status: "status", greenInGrams: "green_in_grams", roastedOutGrams: "roasted_out_grams",
      chargeTempC: "charge_temp_c", turningPointSeconds: "turning_point_seconds",
      turningPointTempC: "turning_point_temp_c", dryEndSeconds: "dry_end_seconds",
      dryEndTempC: "dry_end_temp_c", firstCrackTempC: "first_crack_temp_c",
      dropTempC: "drop_temp_c", curvePhotoUrl: "curve_photo_url", notes: "notes",
    };
    for (const [key, value] of Object.entries(patch) as Array<
      [keyof PatchRoastRequest, string | number | null]
    >)
      writes.push(key === "status"
        ? statement(this.db, "UPDATE roasts SET status = ? WHERE id = ?", value, roastId)
        : statement(this.db, `UPDATE roast_core SET ${columns[key]} = ? WHERE roast_id = ?`, value, roastId));
    if (patch.roasterId !== undefined && patch.roasterId !== null)
      writes.push(statement(this.db, "UPDATE machines SET last_used_at = ? WHERE id = ?", new Date().toISOString(), patch.roasterId));
    writes.push(removeGuard);
    await this.db.batch(writes);
    return (await this.detail(roastId))!;
  }

  async detail(roastId: string): Promise<RoastDetailRest | null> {
    const row = await this.coreRow(roastId);
    if (!row) return null;
    const [events, allRows] = await Promise.all([this.events([roastId]), this.allCoreRows()]);
    const siblingRows = allRows.filter((candidate) =>
      candidate.green_lot_id === row.green_lot_id && candidate.roast_id !== roastId);
    const siblingEvents = await this.events(siblingRows.map((candidate) => candidate.roast_id));
    const base = this.row(row, events.get(roastId) ?? []);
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
      siblings: this.rows(siblingRows, siblingEvents),
    });
  }

  async list(raw: RoastListRequest = {}): Promise<RoastListResponse> {
    const input = RoastListRequestSchema.parse(raw);
    const allRows = await this.allCoreRows();
    const events = await this.events(allRows.map((row) => row.roast_id));
    const filter = input.filter;
    const selected = allRows.filter((row) => {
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
    const rows = this.rows(selected, events);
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
      return (typeof av === "number" && typeof bv === "number"
        ? av - bv : String(av).localeCompare(String(bv))) * direction;
    });
    const offset = decodeCursor(input.after);
    const size = input.first ?? 25;
    return RoastListResponseSchema.parse({
      totalCount: rows.length,
      unfilteredCount: allRows.length,
      pageInfo: {
        hasNextPage: offset + size < rows.length,
        endCursor: offset + size < rows.length ? String(offset + size) : null,
      },
      rows: rows.slice(offset, offset + size),
      facets: this.facets(allRows),
    });
  }

  async planningRoasts(): Promise<readonly PlanningRoastRecord[]> {
    const rows = await this.allCoreRows();
    const events = await this.events(rows.map((row) => row.roast_id));
    /**
     * The same read the local repository makes, against the same table.
     *
     * `empirical_roasts.source_classification` is authoritative — attestation
     * updates it — and a roast with no empirical row contributes nothing, which
     * the planning operation reads as UNVERIFIED_HISTORICAL. Local and
     * production must agree about which roasts may supply numbers, or the same
     * choice would be allowed in one and refused in the other.
     */
    const empiricalRows = await all<{
      roast_id: string;
      source_classification: NonNullable<PlanningRoastRecord["sourceClassification"]>;
      technical_json: string | null;
    }>(this.db, "SELECT roast_id, source_classification, technical_json FROM empirical_roasts");
    const empirical = new Map(empiricalRows.map((row) => [row.roast_id, {
      sourceClassification: row.source_classification,
      technicalAssessment: row.technical_json === null
        ? null
        : JSON.parse(row.technical_json) as PlanningRoastRecord["technicalAssessment"],
    }]));
    return rows.map((row) => {
      const accepted = row.plan_snapshot_json === null
        ? null
        : AcceptedRoastPlanSnapshotSchema.parse(JSON.parse(row.plan_snapshot_json));
      const resolved = accepted?.resolution.resolvedPlan ?? null;
      return {
        id: row.roast_id, batch: row.batch, roastDate: row.roast_date,
        greenLotId: row.green_lot_id,
        machineBatchProfileId: row.machine_batch_profile_id,
        cuppingVerdict: row.cupping_verdict,
        isReference: row.is_reference === 1,
        reachedDrop: (events.get(row.roast_id) ?? []).some((event) => event.milestone === "DROP"),
        corrections: [], advisorState: null,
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

  async machines(): Promise<readonly CoreMachineRow[]> {
    const rows = await all<{
      id: string; name: string; active: number; last_used_at: string | null;
      config_key: string | null; type_text: string | null; roast_count: number;
    }>(this.db, `SELECT m.id, m.name, m.active, m.last_used_at, m.config_key,
      m.type_text, COUNT(c.roast_id) AS roast_count FROM machines m
      LEFT JOIN roast_core c ON c.roaster_id = m.id
      GROUP BY m.id, m.name, m.active, m.last_used_at, m.config_key, m.type_text
      ORDER BY m.name, m.id`);
    return rows.map((row) => ({
      id: row.id, name: row.name, active: row.active === 1,
      lastUsedAt: row.last_used_at, configKey: row.config_key,
      typeText: row.type_text, roastCount: row.roast_count,
    }));
  }

  async worklistProjection(): Promise<WorklistProjection> {
    const [current, rows] = await Promise.all([
      all<{
        id: string; kind: "ADD_DETAILS" | "WAIT" | "CUP_NOW"; roast_id: string;
        batch: string; lot_id: string; lot_name: string;
      }>(this.db, `SELECT w.id, w.kind, c.roast_id, c.batch,
        l.id AS lot_id, l.name AS lot_name FROM roast_work_items w
        JOIN roast_core c ON c.roast_id = w.roast_id
        JOIN green_lots l ON l.id = c.green_lot_id
        WHERE w.status = 'PENDING' ORDER BY c.roast_date DESC, c.batch DESC`),
      this.allCoreRows(),
    ]);
    const events = await this.events(rows.map((row) => row.roast_id));
    const cupReferenceRoasts = rows
      .filter((row) => row.is_reference === 1 && row.cupping_verdict === "NOT_YET_CUPPED")
      .map((row) => {
        const derived = deriveRoastMetrics({
          events: events.get(row.roast_id) ?? [], greenInGrams: row.green_in_grams,
          roastedOutGrams: row.roasted_out_grams, firstCrackTempC: row.first_crack_temp_c,
          dropTempC: row.drop_temp_c,
        });
        return {
          id: row.roast_id, batch: row.batch, roastDate: row.roast_date,
          dtrPct: derived.metrics.dtrPct, execution: row.execution,
          cuppingVerdict: row.cupping_verdict,
          greenLot: { id: row.green_lot_id, name: row.lot_name },
        };
      });
    const misses = new Map<string, { greenLot: { id: string; name: string }; deltas: number[] }>();
    for (const row of rows) {
      if (row.dry_end_seconds == null || row.dry_end_seconds <= 0) continue;
      const accepted = row.plan_snapshot_json === null
        ? null
        : AcceptedRoastPlanSnapshotSchema.parse(JSON.parse(row.plan_snapshot_json));
      const drying = accepted?.resolution.resolvedPlan?.resolvedTargets.dryingSeconds;
      if (!drying) continue;
      const delta = Math.round(row.dry_end_seconds - (drying.min + drying.max) / 2);
      if (Math.abs(delta) <= DRY_TOLERANCE_SECONDS) continue;
      const entry = misses.get(row.green_lot_id) ?? {
        greenLot: { id: row.green_lot_id, name: row.lot_name }, deltas: [],
      };
      entry.deltas.push(delta);
      misses.set(row.green_lot_id, entry);
    }
    const notes = {
      ADD_DETAILS: "Logged from the machine · curve numbers still missing",
      WAIT: "Degassing · nothing to do yet", CUP_NOW: "Rested · put it on the table",
    } as const;
    return WorklistProjectionSchema.parse({
      workItems: current.map((item) => ({
        id: item.id, kind: item.kind, note: notes[item.kind],
        roast: { id: item.roast_id, batch: item.batch,
          greenLot: { id: item.lot_id, name: item.lot_name } },
      })),
      attention: {
        cupReferenceRoasts,
        recheckTolerance: [...misses.values()].map(({ greenLot, deltas }) => ({
          greenLot, missedCount: deltas.length,
          worstDryDeltaSeconds: deltas.reduce((worst, delta) =>
            Math.abs(delta) > Math.abs(worst) ? delta : worst),
        })).sort((a, b) => a.greenLot.name.localeCompare(b.greenLot.name, undefined, { sensitivity: "base" })),
      },
    });
  }

  async planningLots(): Promise<readonly {
    id: string; name: string; process: string | null;
    densityGramsPerLitre: number | null; moisturePct: number | null;
  }[]> {
    const rows = await all<{
      id: string; name: string; process: string | null;
      density_grams_per_litre: number | null; moisture_pct: number | null;
    }>(this.db, `SELECT id, name, process, density_grams_per_litre, moisture_pct
      FROM green_lots ORDER BY name, id`);
    return rows.map((row) => ({
      id: row.id, name: row.name, process: row.process,
      densityGramsPerLitre: row.density_grams_per_litre, moisturePct: row.moisture_pct,
    }));
  }

  async countRoasts(): Promise<number> {
    return (await first<{ n: number }>(this.db, "SELECT COUNT(*) AS n FROM roast_core"))!.n;
  }

  async recordCupping(roastId: string, input: {
    cupping: Record<string, unknown>; notes: string | null; tastingNotes: readonly string[];
  }): Promise<RoastDetailRest> {
    const guardId = `cupping-${crypto.randomUUID()}`;
    const [assertRoast, removeGuard] = guard(
      this.db, guardId, "EXISTS (SELECT 1 FROM roast_core WHERE roast_id = ?)", roastId,
    );
    await this.db.batch([
      assertRoast,
      statement(this.db, `UPDATE roast_core SET cupping_json = ?, notes = ?, tasting_notes_json = ?
        WHERE roast_id = ?`, JSON.stringify(input.cupping), input.notes,
        JSON.stringify([...input.tastingNotes]), roastId),
      statement(this.db, "UPDATE roasts SET status = 'CUPPED' WHERE id = ?", roastId),
      removeGuard,
    ]);
    return (await this.detail(roastId))!;
  }

  async setApprovalReference(
    roastId: string,
    cuppingVerdict: "NOT_YET_CUPPED" | "APPROVED" | "REJECTED",
    isReference: boolean,
  ): Promise<void> {
    const guardId = `reference-${crypto.randomUUID()}`;
    const [assertRoast, removeGuard] = guard(
      this.db, guardId, "EXISTS (SELECT 1 FROM roast_core WHERE roast_id = ?)", roastId,
    );
    const writes = [assertRoast];
    if (isReference)
      writes.push(statement(this.db, `UPDATE roast_core SET is_reference = 0
        WHERE green_lot_id = (SELECT green_lot_id FROM roast_core WHERE roast_id = ?)
          AND roast_id <> ?`, roastId, roastId));
    writes.push(
      statement(this.db, `UPDATE roast_core SET cupping_verdict = ?, is_reference = ?
        WHERE roast_id = ?`, cuppingVerdict, isReference ? 1 : 0, roastId),
      removeGuard,
    );
    await this.db.batch(writes);
  }

  async tastingNoteVocabulary(): Promise<string[]> {
    const rows = await all<{ tasting_notes_json: string }>(
      this.db, "SELECT tasting_notes_json FROM roast_core",
    );
    return [...new Set(rows.flatMap((row) => JSON.parse(row.tasting_notes_json) as string[]))]
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }

  private coreRow(id: string): Promise<CoreRow | null> {
    return first<CoreRow>(this.db, `${SELECT_CORE} WHERE c.roast_id = ?`, id);
  }

  private allCoreRows(): Promise<CoreRow[]> {
    return all<CoreRow>(this.db, `${SELECT_CORE} ORDER BY c.roast_date DESC, c.batch DESC`);
  }

  private async events(roastIds: readonly string[]): Promise<Map<string, RoastEvent[]>> {
    const grouped = new Map<string, RoastEvent[]>();
    if (roastIds.length === 0) return grouped;
    const placeholders = roastIds.map(() => "?").join(", ");
    const rows = await all<EventRow>(this.db, `SELECT id, roast_id, milestone, at_seconds,
      occurred_at, recorded_at, capture_source, initial_capture_source, corrected_at,
      retracted_at, observations_json, abort_reason, note FROM roast_events
      WHERE roast_id IN (${placeholders})`, ...roastIds);
    for (const row of rows) {
      const event = RoastEventSchema.parse({
        id: row.id, roastId: row.roast_id, milestone: row.milestone,
        atSeconds: row.at_seconds, occurredAt: row.occurred_at, recordedAt: row.recorded_at,
        captureSource: row.capture_source, initialCaptureSource: row.initial_capture_source,
        correctedAt: row.corrected_at, retractedAt: row.retracted_at,
        observations: JSON.parse(row.observations_json), abortReason: row.abort_reason,
        note: row.note,
      });
      grouped.set(row.roast_id, [...(grouped.get(row.roast_id) ?? []), event]);
    }
    return grouped;
  }

  private row(row: CoreRow, events: readonly RoastEvent[]): RoastListRow {
    const derived = deriveRoastMetrics({
      events, greenInGrams: row.green_in_grams, roastedOutGrams: row.roasted_out_grams,
      firstCrackTempC: row.first_crack_temp_c, dropTempC: row.drop_temp_c,
    });
    return {
      id: row.roast_id, batch: row.batch, roastDate: row.roast_date, status: row.status,
      greenLot: { id: row.green_lot_id, name: row.lot_name, slug: row.lot_slug,
        origin: row.origin, process: row.process, processSlug: row.process_slug },
      roaster: row.roaster_id === null ? null : { id: row.roaster_id, name: row.roaster_name! },
      machineBatchProfileId: row.machine_batch_profile_id,
      greenInGrams: row.green_in_grams, roastedOutGrams: row.roasted_out_grams,
      turningPointSeconds: row.turning_point_seconds, dryEndSeconds: row.dry_end_seconds,
      chargeTempC: row.charge_temp_c, timing: derived.timing, metrics: derived.metrics,
      sourceClassification: row.source_classification,
      cupping: row.cupping_json === null ? null : {
        total: (JSON.parse(row.cupping_json) as { total: number }).total,
      },
      cuppingVerdict: row.cupping_verdict, isReference: row.is_reference === 1,
    };
  }

  private rows(rows: readonly CoreRow[], events: ReadonlyMap<string, RoastEvent[]>): RoastListRow[] {
    return rows.map((row) => this.row(row, events.get(row.roast_id) ?? []));
  }

  private facets(rows: readonly CoreRow[]): RoastListResponse["facets"] {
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
