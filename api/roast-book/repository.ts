import { sca104Score, restDays } from "../../src/entities/roast-log/maths";
import {
  CuppingSchema,
  RunSheetRowSchema,
  AsRoastedRowSchema,
  type AsRoastedRow,
  type CreateRoastRecordRequest,
  type Cupping,
  type LotProfile,
  type Plan,
  type PlanFields,
  type RoastRecord,
  type RoastRecordFields,
  type RoastSummary,
  type SaveRoastRecordRequest,
  type TastingNote,
  type SaveCuppingRequest,
  type SheetSourceKind,
} from "../../src/shared/api/contracts";
import { sql, type Statement, type Store } from "../store";

/** Node creates these; the Worker gets them from migrations/0007_roast_book.sql and 0009_plan_from_roast.sql. */
export const ROAST_BOOK_SCHEMA = `
CREATE TABLE IF NOT EXISTS roast_plans (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL REFERENCES green_lots(id) ON DELETE CASCADE,
  roaster_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  grams INTEGER NOT NULL,
  planned_for TEXT,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('PROFILE', 'ROAST', 'DEFAULT', 'BLANK')),
  source_roast_id TEXT,
  source_rows_json TEXT NOT NULL,
  charge_c REAL,
  rows_json TEXT NOT NULL,
  roast_id TEXT REFERENCES roasts(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS roast_plans_by_lot ON roast_plans(lot_id, updated_at);
CREATE TRIGGER IF NOT EXISTS roast_plans_locked_once_recorded
  BEFORE UPDATE ON roast_plans
  WHEN OLD.roast_id IS NOT NULL AND NEW.roast_id IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'a recorded plan is locked'); END;
CREATE TABLE IF NOT EXISTS lot_profiles (
  lot_id TEXT NOT NULL REFERENCES green_lots(id) ON DELETE CASCADE,
  roaster_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  grams INTEGER NOT NULL,
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  PRIMARY KEY (lot_id, roaster_id, grams)
);`;

/**
 * A database made before plans could start from a roast keeps the old CHECK;
 * this rebuilds its plans table as migrations/0009_plan_from_roast.sql does.
 */
export const upgradeRoastPlans = (database: { prepare: (sql: string) => { get: () => unknown }; exec: (sql: string) => void }) => {
  const table = database.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'roast_plans'").get() as { sql: string } | undefined;
  if (table === undefined || table.sql.includes("'ROAST'")) return;
  database.exec(`BEGIN;
    DROP TRIGGER IF EXISTS roast_plans_locked_once_recorded;
    DROP INDEX IF EXISTS roast_plans_by_lot;
    ALTER TABLE roast_plans RENAME TO roast_plans_was;
    ${ROAST_BOOK_SCHEMA.slice(0, ROAST_BOOK_SCHEMA.indexOf("CREATE TABLE IF NOT EXISTS lot_profiles"))}
    INSERT INTO roast_plans SELECT * FROM roast_plans_was;
    DROP TABLE roast_plans_was;
    COMMIT;`);
};

export const ROAST_CORE_COLUMNS: readonly [string, string][] = [
  ["plan_id", "TEXT"],
  ["sheet_source_kind", "TEXT"],
  ["sheet_source_rows_json", "TEXT"],
  ["as_roasted_rows_json", "TEXT"],
  ["next_roast", "TEXT"],
  ["roasted_at", "TEXT"],
];

export class RoastBookError extends Error {
  readonly code: "NOT_FOUND" | "INVALID_ACTION";

  constructor(code: "NOT_FOUND" | "INVALID_ACTION", message: string) {
    super(message);
    this.code = code;
  }
}

const rows = (json: string | null) => (json === null ? [] : RunSheetRowSchema.array().parse(JSON.parse(json)));
const asRoasted = (json: string | null) => (json === null ? [] : AsRoastedRowSchema.array().parse(JSON.parse(json)));
const withoutWhy = (sheet: readonly AsRoastedRow[]) => sheet.map(({ why: _why, ...row }) => row);

/** R-004 */
export const roastNumber = (batch: string) => `R-${batch.padStart(3, "0")}`;

interface PlanRow {
  id: string;
  lot_id: string;
  roaster_id: string;
  grams: number;
  planned_for: string | null;
  source_kind: Exclude<SheetSourceKind, "PLAN">;
  source_roast_id: string | null;
  source_rows_json: string;
  charge_c: number | null;
  rows_json: string;
  roast_id: string | null;
  updated_at: string;
}

const toPlan = (row: PlanRow): Plan => ({
  id: row.id,
  lotId: row.lot_id,
  roasterId: row.roaster_id,
  grams: row.grams,
  plannedFor: row.planned_for,
  sourceKind: row.source_kind,
  sourceRoastId: row.source_roast_id,
  sourceRows: rows(row.source_rows_json),
  chargeC: row.charge_c,
  rows: rows(row.rows_json),
  roastId: row.roast_id,
  updatedAt: row.updated_at,
});

interface RoastRow {
  roast_id: string;
  batch: string;
  roast_date: string;
  roasted_at: string;
  status: string;
  green_lot_id: string;
  lot_name: string;
  lot_short_name: string | null;
  roaster_id: string | null;
  roaster_name: string | null;
  green_in_grams: number | null;
  roasted_out_grams: number | null;
  charge_temp_c: number | null;
  drop_temp_c: number | null;
  dry_end_seconds: number | null;
  first_crack_seconds: number | null;
  drop_seconds: number | null;
  bean: number | null;
  ground: number | null;
  cupping_json: string | null;
  notes: string | null;
  next_roast: string | null;
  photo_id: string | null;
  saved: number;
  plan_id: string | null;
  sheet_source_kind: SheetSourceKind | null;
  sheet_source_rows_json: string | null;
  as_roasted_rows_json: string | null;
}

/** The latest entry that has not been taken back. */
const milestone = (name: string) => `(SELECT at_seconds FROM roast_events e
  WHERE e.roast_id = rc.roast_id AND e.milestone = '${name}' AND e.retracted_at IS NULL
  ORDER BY e.recorded_at DESC, e.id DESC LIMIT 1)`;

const colour = (form: string) => `(SELECT value FROM roast_colour_measurements c
  WHERE c.roast_id = rc.roast_id AND c.sample_form = '${form}'
  ORDER BY c.measured_at DESC, c.id DESC LIMIT 1)`;

const SELECT_ROAST = `
  SELECT rc.roast_id, rc.batch, rc.roast_date, COALESCE(rc.roasted_at, rc.created_at) AS roasted_at, r.status, rc.green_lot_id, gl.name AS lot_name, gl.short_name AS lot_short_name,
    rc.roaster_id, m.name AS roaster_name, rc.green_in_grams, rc.roasted_out_grams, rc.charge_temp_c, rc.drop_temp_c,
    COALESCE(rc.dry_end_seconds, ${milestone("DRY_END")}) AS dry_end_seconds,
    ${milestone("FIRST_CRACK_START")} AS first_crack_seconds,
    ${milestone("DROP")} AS drop_seconds,
    ${colour("WHOLE_BEAN")} AS bean,
    ${colour("GROUND")} AS ground,
    rc.cupping_json, rc.notes, rc.next_roast,
    (SELECT a.id FROM roast_attachments a WHERE a.roast_id = rc.roast_id AND a.kind = 'CURVE_SCREENSHOT'
      ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS photo_id,
    EXISTS (SELECT 1 FROM lot_profiles p WHERE p.roast_id = rc.roast_id) AS saved,
    rc.plan_id, rc.sheet_source_kind, rc.sheet_source_rows_json, rc.as_roasted_rows_json
  FROM roast_core rc
  JOIN roasts r ON r.id = rc.roast_id
  JOIN green_lots gl ON gl.id = rc.green_lot_id
  LEFT JOIN machines m ON m.id = rc.roaster_id`;

const ORDER = "ORDER BY rc.roast_date DESC, CAST(rc.batch AS INTEGER) DESC";

/** Only the SCA-104 form is read; roasts cupped on the old form show as not scored. */
const cuppingOf = (json: string | null): Cupping | null => {
  if (json === null) return null;
  const parsed = CuppingSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : null;
};

const distinctNotes = (notes: readonly TastingNote[]): TastingNote[] => {
  const seen = new Set<string>();
  return notes.filter((note) => {
    const word = note.word.trim().toLowerCase();
    if (seen.has(word)) return false;
    seen.add(word);
    return true;
  });
};

const toSummary = (row: RoastRow): RoastSummary => {
  const cupping = cuppingOf(row.cupping_json);
  return {
    id: row.roast_id,
    number: roastNumber(row.batch),
    roastDate: row.roast_date,
    roastedAt: row.roasted_at,
    draft: row.status === "DRAFT",
    lotId: row.green_lot_id,
    lotTitle: row.lot_short_name ?? row.lot_name,
    roasterId: row.roaster_id,
    roasterName: row.roaster_name,
    chargeGrams: row.green_in_grams,
    chargeC: row.charge_temp_c,
    roastedGrams: row.roasted_out_grams,
    dropTempC: row.drop_temp_c,
    dryEndSeconds: row.dry_end_seconds,
    firstCrackSeconds: row.first_crack_seconds,
    dropSeconds: row.drop_seconds,
    colour: { bean: row.bean, ground: row.ground },
    score: cupping?.score ?? null,
    cuppedOn: cupping?.cuppedOn ?? null,
    tastingNotes: cupping === null ? [] : distinctNotes([...cupping.aroma, ...cupping.flavour]),
    verdict: cupping?.verdict ?? null,
    notes: row.notes ?? "",
    nextRoast: row.next_roast,
    photoId: row.photo_id,
    savedAsProfile: row.saved === 1,
  };
};

const toRecord = (row: RoastRow): RoastRecord => ({
  ...toSummary(row),
  planId: row.plan_id,
  sourceKind: row.sheet_source_kind,
  sourceRows: rows(row.sheet_source_rows_json),
  rows: asRoasted(row.as_roasted_rows_json),
  cupping: cuppingOf(row.cupping_json),
});

const MILESTONES = [
  ["firstCrackSeconds", "FIRST_CRACK_START"],
  ["dropSeconds", "DROP"],
] as const;

const COLOURS = [
  ["bean", "WHOLE_BEAN"],
  ["ground", "GROUND"],
] as const;

export const createRoastBookRepository = (store: Store, now: () => string = () => new Date().toISOString()) => {
  const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

  const plan = async (id: string): Promise<Plan> => {
    const row = await store.first<PlanRow>(sql("SELECT * FROM roast_plans WHERE id = ?", id));
    if (!row) throw new RoastBookError("NOT_FOUND", `No plan ${id}.`);
    return toPlan(row);
  };

  const roast = async (id: string): Promise<RoastRecord> => {
    const row = await store.first<RoastRow>(sql(`${SELECT_ROAST} WHERE rc.roast_id = ?`, id));
    if (!row) throw new RoastBookError("NOT_FOUND", `No roast ${id}.`);
    return toRecord(row);
  };

  const requireLotAndRoaster = async (lotId: string, roasterId: string) => {
    if (!(await store.first(sql("SELECT 1 AS ok FROM green_lots WHERE id = ?", lotId))))
      throw new RoastBookError("NOT_FOUND", `No lot ${lotId}.`);
    if (!(await store.first(sql("SELECT 1 AS ok FROM machines WHERE id = ?", roasterId))))
      throw new RoastBookError("NOT_FOUND", `No roaster ${roasterId}.`);
  };

  /** Entered after the roast: a changed time takes the old entry back and adds the new one. */
  const milestoneStatements = (roastId: string, was: RoastRecord | null, fields: RoastRecordFields, at: string): Statement[] =>
    MILESTONES.flatMap(([field, name]) => {
      const value = fields[field];
      if (was !== null && was[field] === value) return [];
      return [
        sql("UPDATE roast_events SET retracted_at = ? WHERE roast_id = ? AND milestone = ? AND retracted_at IS NULL", at, roastId, name),
        ...(value === null
          ? []
          : [sql(
              `INSERT INTO roast_events (id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
                capture_source, initial_capture_source, observations_json)
               VALUES (?, ?, ?, ?, NULL, ?, 'ENTERED_AFTERWARD', 'ENTERED_AFTERWARD', '[]')`,
              newId("event"), roastId, name, value, at,
            )]),
      ];
    });

  const colourStatements = (roastId: string, was: RoastRecord | null, fields: RoastRecordFields, at: string): Statement[] =>
    COLOURS.flatMap(([field, form]) => {
      const value = fields.colour[field];
      if (was !== null && was.colour[field] === value) return [];
      return [
        sql("DELETE FROM roast_colour_measurements WHERE roast_id = ? AND sample_form = ?", roastId, form),
        ...(value === null
          ? []
          : [sql(
              `INSERT INTO roast_colour_measurements (id, roast_id, value, scale, device, sample_form, measured_at, source_classification)
               VALUES (?, ?, ?, 'Agtron', NULL, ?, ?, 'MANUALLY_ATTESTED_REAL')`,
              newId("colour"), roastId, value, form, at,
            )]),
      ];
    });

  const coreValues = (fields: RoastRecordFields) => [
    fields.chargeGrams, fields.roastedGrams, fields.chargeC, fields.dropTempC, fields.dryEndSeconds,
    fields.notes, fields.sourceKind, JSON.stringify(fields.sourceRows), JSON.stringify(fields.rows),
  ] as const;

  return {
    plan,

    /** Plans not yet recorded, newest first: one lot's, or every lot's. */
    openPlans: async (lotId?: string): Promise<Plan[]> =>
      (await store.all<PlanRow>(lotId === undefined
        ? sql("SELECT * FROM roast_plans WHERE roast_id IS NULL ORDER BY updated_at DESC, id DESC")
        : sql("SELECT * FROM roast_plans WHERE lot_id = ? AND roast_id IS NULL ORDER BY updated_at DESC, id DESC", lotId),
      )).map(toPlan),

    createPlan: async (fields: PlanFields): Promise<Plan> => {
      await requireLotAndRoaster(fields.lotId, fields.roasterId);
      const id = newId("plan");
      await store.batch([sql(
        `INSERT INTO roast_plans (id, lot_id, roaster_id, grams, planned_for, source_kind, source_roast_id,
          source_rows_json, charge_c, rows_json, roast_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        id, fields.lotId, fields.roasterId, fields.grams, fields.plannedFor, fields.sourceKind, fields.sourceRoastId,
        JSON.stringify(fields.sourceRows), fields.chargeC, JSON.stringify(fields.rows), now(),
      )]);
      return plan(id);
    },

    savePlan: async (id: string, fields: PlanFields): Promise<Plan> => {
      const was = await plan(id);
      if (was.roastId !== null) throw new RoastBookError("INVALID_ACTION", "This plan is locked. Its roast is recorded.");
      await requireLotAndRoaster(fields.lotId, fields.roasterId);
      await store.batch([sql(
        `UPDATE roast_plans SET lot_id = ?, roaster_id = ?, grams = ?, planned_for = ?, source_kind = ?, source_roast_id = ?,
          source_rows_json = ?, charge_c = ?, rows_json = ?, updated_at = ? WHERE id = ?`,
        fields.lotId, fields.roasterId, fields.grams, fields.plannedFor, fields.sourceKind, fields.sourceRoastId,
        JSON.stringify(fields.sourceRows), fields.chargeC, JSON.stringify(fields.rows), now(), id,
      )]);
      return plan(id);
    },

    roast,

    /** Recorded roasts, or with `drafts` the quick-recorded ones still pending. */
    roasts: async (filter: { lotId?: string; drafts?: boolean } = {}): Promise<RoastSummary[]> => {
      const status = filter.drafts === true ? "r.status = 'DRAFT'" : "r.status != 'DRAFT'";
      return (filter.lotId === undefined
        ? await store.all<RoastRow>(sql(`${SELECT_ROAST} WHERE ${status} ${ORDER}`))
        : await store.all<RoastRow>(sql(`${SELECT_ROAST} WHERE ${status} AND rc.green_lot_id = ? ${ORDER}`, filter.lotId))
      ).map(toSummary);
    },

    /**
     * Quick record: a draft with its lot, green weight and time. The charge comes
     * off the lot's stock, and the plan, if there is one, is locked in the same
     * write. The as-roasted sheet starts from the plan.
     */
    createRoast: async (request: CreateRoastRecordRequest): Promise<RoastRecord> => {
      await requireLotAndRoaster(request.lotId, request.roasterId);
      const from = request.planId === null ? null : await plan(request.planId);
      if (from?.roastId) throw new RoastBookError("INVALID_ACTION", "This plan is locked. Its roast is recorded.");
      const last = await store.first<{ n: number | null }>(sql("SELECT MAX(CAST(batch AS INTEGER)) AS n FROM roast_core"));
      const batch = String((last?.n ?? 0) + 1).padStart(2, "0");
      const id = newId("roast");
      const at = now();
      await store.batch([
        sql("INSERT INTO roasts (id, status) VALUES (?, 'DRAFT')", id),
        sql(
          `INSERT INTO roast_core (roast_id, batch, roast_date, roasted_at, green_lot_id, roaster_id, green_in_grams,
            charge_temp_c, notes, sheet_source_kind, sheet_source_rows_json, as_roasted_rows_json, plan_id,
            source_classification, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 'MANUALLY_ATTESTED_REAL', ?)`,
          id, batch, request.roastDate, request.roastedAt, request.lotId, request.roasterId, request.chargeGrams,
          from?.chargeC ?? null, from === null ? null : "PLAN", from === null ? null : JSON.stringify(from.rows),
          from === null ? null : JSON.stringify(from.rows.map((row) => ({ ...row, why: "" }))), from?.id ?? null, at,
        ),
        sql("INSERT INTO empirical_roasts (roast_id, source_classification, execution, corrections_json) VALUES (?, 'MANUALLY_ATTESTED_REAL', NULL, '[]')", id),
        ...(from === null
          ? []
          : [sql("UPDATE roast_plans SET roast_id = ?, updated_at = ? WHERE id = ? AND roast_id IS NULL", id, at, from.id)]),
        sql("UPDATE machines SET last_used_at = ? WHERE id = ?", at, request.roasterId),
      ]);
      return roast(id);
    },

    saveRoast: async (id: string, { finish, ...fields }: SaveRoastRecordRequest): Promise<RoastRecord> => {
      const was = await roast(id);
      const at = now();
      await store.batch([
        sql(
          `UPDATE roast_core SET green_in_grams = ?, roasted_out_grams = ?, charge_temp_c = ?, drop_temp_c = ?,
            dry_end_seconds = ?, notes = ?, sheet_source_kind = ?, sheet_source_rows_json = ?, as_roasted_rows_json = ?
           WHERE roast_id = ?`,
          ...coreValues(fields), id,
        ),
        ...milestoneStatements(id, was, fields, at),
        ...colourStatements(id, was, fields, at),
        ...(finish && was.draft ? [sql("UPDATE roasts SET status = 'RESTING' WHERE id = ? AND status = 'DRAFT'", id)] : []),
      ]);
      return roast(id);
    },

    /** Weighed after cooling, on its own so the pending list can save it as it is typed. */
    saveRoastedWeight: async (id: string, roastedGrams: number | null): Promise<RoastRecord> => {
      const was = await roast(id);
      if (roastedGrams !== null && was.chargeGrams !== null && roastedGrams >= was.chargeGrams)
        throw new RoastBookError("INVALID_ACTION", `Roasted weight must be less than ${was.chargeGrams} g.`);
      await store.batch([sql("UPDATE roast_core SET roasted_out_grams = ? WHERE roast_id = ?", roastedGrams, id)]);
      return roast(id);
    },

    /**
     * Deletes a roast and everything recorded about it. Its charge goes back
     * into the lot's stock and its plan opens again. Marking it ABORTED first
     * is what lets its photos go (see migrations/0008_quick_record.sql). Old
     * comparisons and experiments that name it go too.
     */
    deleteRoast: async (id: string): Promise<void> => {
      await roast(id);
      await store.batch([
        sql("UPDATE roasts SET status = 'ABORTED' WHERE id = ? AND status != 'DRAFT'", id),
        sql("UPDATE roast_plans SET roast_id = NULL, updated_at = ? WHERE roast_id = ?", now(), id),
        sql("DELETE FROM roast_comparisons WHERE roast_a_id = ? OR roast_b_id = ?", id, id),
        sql(
          "DELETE FROM deferred_work_items WHERE roast_id = ? OR experiment_id IN (SELECT id FROM experiments WHERE baseline_roast_id = ?)",
          id, id,
        ),
        sql("DELETE FROM experiments WHERE baseline_roast_id = ?", id),
        sql("UPDATE experiments SET roast_id = NULL WHERE roast_id = ?", id),
        sql("DELETE FROM lot_profiles WHERE roast_id = ?", id),
        sql("DELETE FROM roast_attachments WHERE roast_id = ?", id),
        sql("DELETE FROM roast_events WHERE roast_id = ?", id),
        sql("DELETE FROM roast_colour_measurements WHERE roast_id = ?", id),
        sql("DELETE FROM roast_source_attestations WHERE roast_id = ?", id),
        sql("DELETE FROM roast_work_items WHERE roast_id = ?", id),
        sql("DELETE FROM empirical_roasts WHERE roast_id = ?", id),
        sql("DELETE FROM roast_core WHERE roast_id = ?", id),
        sql("DELETE FROM roasts WHERE id = ?", id),
      ]);
    },

    saveNextRoast: async (id: string, nextRoast: string): Promise<RoastRecord> => {
      await roast(id);
      await store.batch([sql("UPDATE roast_core SET next_roast = ? WHERE roast_id = ?", nextRoast.trim() || null, id)]);
      return roast(id);
    },

    /** One cupping per roast: saving again replaces it. */
    saveCupping: async (id: string, request: SaveCuppingRequest): Promise<RoastRecord> => {
      const was = await roast(id);
      const { nextRoast, ...form } = request;
      const a = form.attributes;
      const result = sca104Score(
        [a.fragrance, a.aroma, a.flavour, a.aftertaste, a.acidity, a.sweetness, a.mouthfeel, a.overall],
        form.cups === 5 ? { nonUniform: form.nonUniform, defective: form.defective } : {},
      );
      const cupping: Cupping = {
        ...form,
        ...(form.cups === 1 ? { nonUniform: 0, defective: 0 } : {}),
        form: "SCA_104",
        ...result,
        restDays: restDays(was.roastDate, form.cuppedOn),
      };
      await store.batch([
        sql("UPDATE roast_core SET cupping_json = ?, next_roast = ? WHERE roast_id = ?", JSON.stringify(cupping), nextRoast.trim() || null, id),
        sql("UPDATE roasts SET status = 'CUPPED' WHERE id = ? AND status != 'CUPPED'", id),
      ]);
      return roast(id);
    },

    /** One profile per lot, roaster and batch size: saving another replaces it. */
    saveProfile: async (id: string): Promise<RoastRecord> => {
      const was = await roast(id);
      if (was.roasterId === null || was.chargeGrams === null)
        throw new RoastBookError("INVALID_ACTION", "Enter the charge weight before saving this roast as a profile.");
      await store.batch([sql(
        `INSERT INTO lot_profiles (lot_id, roaster_id, grams, roast_id) VALUES (?, ?, ?, ?)
         ON CONFLICT (lot_id, roaster_id, grams) DO UPDATE SET roast_id = excluded.roast_id`,
        was.lotId, was.roasterId, was.chargeGrams, id,
      )]);
      return roast(id);
    },

    profiles: async (lotId: string): Promise<LotProfile[]> => {
      const saved = await store.all<{ roaster_id: string; grams: number; roast_id: string }>(sql(
        "SELECT roaster_id, grams, roast_id FROM lot_profiles WHERE lot_id = ? ORDER BY grams DESC", lotId,
      ));
      return Promise.all(saved.map(async (profile) => {
        const from = await roast(profile.roast_id);
        return {
          lotId,
          roasterId: profile.roaster_id,
          grams: profile.grams,
          roastId: from.id,
          roastNumber: from.number,
          chargeC: from.chargeC,
          rows: withoutWhy(from.rows),
          firstCrackSeconds: from.firstCrackSeconds,
          dropSeconds: from.dropSeconds,
        };
      }));
    },
  };
};

export type RoastBookRepository = ReturnType<typeof createRoastBookRepository>;
