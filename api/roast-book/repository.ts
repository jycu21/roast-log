import { createRoasterRepository } from "../roasters/repository";
import { needsTypedSheet, validateManualSheet, snapshotMachine } from "../../src/entities/run-sheet/manual-sheet";
import { confirmedTargets } from "../../src/entities/run-sheet/checkpoint-evidence";
import { sca104Score, restDays } from "../../src/entities/roast-log/maths";
import {
  SheetContextSchema,
  PlanTargetsSchema,
  PlanMilestonesSchema,
  type PlanMilestones,
  type PlanTargets,
  type SheetContext,
  CuppingSchema,
  CuppingDraftSchema,
  RunSheetRowSchema,
  AsRoastedRowSchema,
  type AsRoastedRow,
  ExecutionEvidenceSchema,
  type CreateRoastRecordRequest,
  type LinkStepsRequest,
  type Cupping,
  type CuppingDraft,
  type CuppingDraftSummary,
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
import { checkReview } from "./review";

/** Node creates these; the Worker gets them from migrations 0007, 0009 and 0011. */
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
);
CREATE TABLE IF NOT EXISTS roast_record_history (
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  recorded_at TEXT NOT NULL,
  previous_json TEXT NOT NULL,
  PRIMARY KEY (roast_id, revision)
);

CREATE TABLE IF NOT EXISTS cupping_history (
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  replaced_at TEXT NOT NULL,
  cupping_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cupping_history_by_roast ON cupping_history(roast_id);

CREATE TABLE IF NOT EXISTS roast_save_requests (
  request_id TEXT PRIMARY KEY,
  roast_id TEXT REFERENCES roasts(id) ON DELETE SET NULL,
  input_json TEXT NOT NULL,
  valid INTEGER NOT NULL CONSTRAINT roast_save_current CHECK (valid = 1)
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
  ["record_revision", "INTEGER NOT NULL DEFAULT 0"],
  ["execution_json", "TEXT"],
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
  sheet_json: string | null;
  revision: number;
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
  origin: "USER" | "GENERATED";
  name?: string | null;
  targets_json?: string | null;
  milestones_json?: string | null;
}

/** Stored targets, or none when nothing was aimed for. */
const targetsOf = (json: string | null | undefined): PlanTargets | null => {
  if (!json) return null;
  const parsed = PlanTargetsSchema.parse(JSON.parse(json));
  return Object.keys(parsed).length === 0 ? null : parsed;
};
const targetsJson = (targets: PlanTargets | undefined): string | null =>
  targets === undefined || Object.keys(targets).length === 0 ? null : JSON.stringify(targets);

/** Stored milestones, or none when neither is set. */
const milestonesOf = (json: string | null | undefined): PlanMilestones | null => {
  if (!json) return null;
  const parsed = PlanMilestonesSchema.parse(JSON.parse(json));
  return Object.keys(parsed).length === 0 ? null : parsed;
};
const milestonesJson = (milestones: PlanMilestones | undefined): string | null =>
  milestones === undefined || Object.keys(milestones).length === 0 ? null : JSON.stringify(milestones);

const toPlan = (row: PlanRow): Plan => ({
  origin: row.origin,
  name: row.name ?? null,
  ...(targetsOf(row.targets_json) === null ? {} : { targets: targetsOf(row.targets_json)! }),
  ...(milestonesOf(row.milestones_json) === null ? {} : { milestones: milestonesOf(row.milestones_json)! }),
  sheet: row.sheet_json ? SheetContextSchema.parse(JSON.parse(row.sheet_json)) : undefined,
  revision: row.revision,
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
  sheet_json: string | null;
  intended_grams: number | null;
  dry_conflict: number | null;
  real_source: number | null;
  record_revision: number;
  execution_json: string | null;
  dry_end_temp_c: number | null;
  first_crack_temp_c: number | null;
  turning_point_temp_c: number | null;
  turning_point_seconds: number | null;
  roast_id: string;
  batch: string;
  roast_date: string;
  roasted_at: string;
  status: string;
  green_lot_id: string;
  lot_name: string;
  roaster_id: string | null;
  roaster_name: string | null;
  green_in_grams: number | null;
  roasted_out_grams: number | null;
  weight_status: "NOT_TAKEN" | null;
  skip_cupping: number;
  charge_temp_c: number | null;
  drop_temp_c: number | null;
  dry_end_seconds: number | null;
  first_crack_seconds: number | null;
  drop_seconds: number | null;
  bean: number | null;
  ground: number | null;
  cupping_json: string | null;
  cupping_draft_json: string | null;
  notes: string | null;
  next_roast: string | null;
  photo_id: string | null;
  curve_csv_id: string | null;
  saved: number;
  profile_name: string | null;
  plan_name: string | null;
  plan_targets_json: string | null;
  plan_milestones_json: string | null;
  plan_id: string | null;
  sheet_source_kind: SheetSourceKind | null;
  sheet_source_rows_json: string | null;
  as_roasted_rows_json: string | null;
}

/** The latest entry that has not been taken back. */
const milestone = (name: string) => `(SELECT at_seconds FROM roast_events e
  WHERE e.roast_id = rc.roast_id AND e.milestone = '${name}' AND e.retracted_at IS NULL
  ORDER BY CASE e.capture_source WHEN 'ENTERED_AFTERWARD' THEN 3 WHEN 'CAPTURED_LIVE' THEN 2
    WHEN 'IMPORTED_ARTIFACT' THEN 1 ELSE 0 END DESC, COALESCE(e.corrected_at, e.recorded_at) DESC, e.id DESC LIMIT 1)`;

const colour = (form: string) => `(SELECT value FROM roast_colour_measurements c
  WHERE c.roast_id = rc.roast_id AND c.sample_form = '${form}'
  ORDER BY c.measured_at DESC, c.id DESC LIMIT 1)`;

const SELECT_ROAST = `
  SELECT rc.roast_id, rc.sheet_json, rc.intended_grams, rc.batch, rc.roast_date, COALESCE(rc.roasted_at, rc.created_at) AS roasted_at, r.status, rc.green_lot_id, gl.name AS lot_name,
    rc.roaster_id, m.name AS roaster_name, rc.green_in_grams, rc.roasted_out_grams, rc.weight_status, rc.charge_temp_c, rc.drop_temp_c,
    (SELECT e.source_classification IN ('REAL_ARTIFACT','MANUALLY_ATTESTED_REAL')
      FROM empirical_roasts e WHERE e.roast_id = rc.roast_id) AS real_source,
    rc.dry_end_seconds <> ${milestone("DRY_END")} AS dry_conflict,
    rc.record_revision, rc.execution_json, rc.first_crack_temp_c, rc.dry_end_temp_c,
    rc.turning_point_seconds, rc.turning_point_temp_c,
    CASE WHEN json_extract(rc.execution_json, '$.dryEndCleared') = 1 THEN NULL
      ELSE COALESCE(rc.dry_end_seconds, ${milestone("DRY_END")}) END AS dry_end_seconds,
    ${milestone("FIRST_CRACK_START")} AS first_crack_seconds,
    ${milestone("DROP")} AS drop_seconds,
    ${colour("WHOLE_BEAN")} AS bean,
    ${colour("GROUND")} AS ground,
    rc.cupping_json, rc.cupping_draft_json, rc.skip_cupping, rc.notes, rc.next_roast,
    (SELECT a.id FROM roast_attachments a WHERE a.roast_id = rc.roast_id AND a.kind = 'CURVE_SCREENSHOT'
      ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS photo_id,
    (SELECT a.id FROM roast_attachments a WHERE a.roast_id = rc.roast_id AND a.kind = 'OTHER'
      AND a.storage_key IS NOT NULL AND (lower(a.file_name) LIKE '%.csv' OR lower(a.media_type) LIKE 'text/csv%')
      ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS curve_csv_id,
    EXISTS (SELECT 1 FROM lot_profiles p WHERE p.roast_id = rc.roast_id) AS saved,
    (SELECT p.name FROM lot_profiles p WHERE p.roast_id = rc.roast_id LIMIT 1) AS profile_name,
    COALESCE(rc.profile_name, (SELECT pl.name FROM roast_plans pl WHERE pl.id = rc.plan_id)) AS plan_name,
    (SELECT pl.targets_json FROM roast_plans pl WHERE pl.id = rc.plan_id) AS plan_targets_json,
    (SELECT pl.milestones_json FROM roast_plans pl WHERE pl.id = rc.plan_id) AS plan_milestones_json,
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

const cuppingDraftOf = (json: string | null): CuppingDraft | null => {
  if (json === null) return null;
  const parsed = CuppingDraftSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : null;
};

const cuppingDraftSummaryOf = (draft: CuppingDraft | null): CuppingDraftSummary | null => {
  if (draft === null) return null;
  const scoredCount = Object.values(draft.attributes).filter((v) => v !== null).length;
  return { scoredCount, updatedAt: draft.updatedAt ?? null };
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
  const evidence = row.execution_json === null ? null : ExecutionEvidenceSchema.parse(JSON.parse(row.execution_json));
  const measurements = {
    evidence, dryEndConflict: row.dry_conflict === 1,
    dryEndTempC: row.dry_end_temp_c, firstCrackTempC: row.first_crack_temp_c,
    chargeGrams: row.green_in_grams, roastedGrams: row.roasted_out_grams, dropTempC: row.drop_temp_c,
    dryEndSeconds: row.dry_end_seconds, firstCrackSeconds: row.first_crack_seconds, dropSeconds: row.drop_seconds,
  };
  const realCompleted = row.real_source === 1 && ["RESTING", "READY", "CUPPED"].includes(row.status);
  const targets = confirmedTargets(measurements, realCompleted);
  return {
    ...measurements, realCompleted,
    weightNotTaken: row.weight_status === "NOT_TAKEN",
    id: row.roast_id,
    sheet: row.sheet_json ? SheetContextSchema.parse(JSON.parse(row.sheet_json)) : undefined,
    intendedGrams: row.intended_grams,
    revision: row.record_revision,
    measuredWeightLossPct: targets.weightLossPct,
    turningPointSeconds: row.turning_point_seconds,
    turningPointTempC: row.turning_point_temp_c,
    number: roastNumber(row.batch),
    roastDate: row.roast_date,
    roastedAt: row.roasted_at,
    draft: row.status === "DRAFT",
    lotId: row.green_lot_id,
    lotTitle: row.lot_name,
    roasterId: row.roaster_id,
    roasterName: row.roaster_name,
    chargeC: row.charge_temp_c,
    colour: { bean: row.bean, ground: row.ground },
    score: cupping?.score ?? null,
    cuppedOn: cupping?.cuppedOn ?? null,
    skipCupping: row.skip_cupping === 1,
    cuppingDraftSummary: cuppingDraftSummaryOf(cuppingDraftOf(row.cupping_draft_json)),
    tastingNotes: cupping === null ? [] : distinctNotes([...cupping.aroma, ...cupping.flavour]),
    verdict: cupping?.verdict ?? null,
    impression: cupping?.overallImpression.trim() || null,
    notes: row.notes ?? "",
    nextRoast: row.next_roast,
    photoId: row.photo_id,
    ...(row.curve_csv_id ? { curveCsvId: row.curve_csv_id } : {}),
    savedAsProfile: row.saved === 1,
    // Profiles saved before they had names go by their roast.
    profileName: row.saved === 1 ? row.profile_name ?? roastNumber(row.batch) : null,
    planName: row.plan_name ?? null,
    planTargets: targetsOf(row.plan_targets_json),
    planMilestones: milestonesOf(row.plan_milestones_json),
  };
};

const toRecord = (row: RoastRow, earlier: readonly string[] = []): RoastRecord => ({
  ...toSummary(row),
  earlierCuppings: earlier.flatMap((json) => {
    const cup = cuppingOf(json);
    return cup ? [{ cuppedOn: cup.cuppedOn, score: cup.score, restDays: cup.restDays }] : [];
  }),
  planId: row.plan_id,
  sourceKind: row.sheet_source_kind,
  sourceRows: rows(row.sheet_source_rows_json),
  rows: asRoasted(row.as_roasted_rows_json),
  cupping: cuppingOf(row.cupping_json),
  cuppingDraft: cuppingDraftOf(row.cupping_draft_json),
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
    const earlier = await store.all<{ cupping_json: string }>(sql(
      "SELECT cupping_json FROM cupping_history WHERE roast_id = ? ORDER BY json_extract(cupping_json, '$.cuppedOn') DESC, replaced_at DESC", id));
    return toRecord(row, earlier.map((r) => r.cupping_json));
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

  const colourStatements = (roastId: string, was: RoastRecord | null, fields: Pick<RoastRecordFields, "colour">, at: string): Statement[] =>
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

  // Insert the receipt and assert the revision in the same transaction as
  // the data. A failed CHECK rolls back the whole batch on SQLite and D1.
  const write = async (
    requestId: string | undefined, input: unknown,
    prepare: () => Promise<{ id: string; guard: Statement; statements: Statement[] }>,
  ): Promise<RoastRecord> => {
    const key = requestId ?? newId("legacy-save");
    const payload = JSON.stringify(input);
    const replay = async () => {
      const prior = await store.first<{ roast_id: string | null; input_json: string }>(
        sql("SELECT roast_id, input_json FROM roast_save_requests WHERE request_id = ?", key));
      if (!prior) return null;
      if (!prior.roast_id || prior.input_json !== payload)
        throw new RoastBookError("INVALID_ACTION", "This save ID has already been used.");
      return roast(prior.roast_id);
    };
    const previous = await replay();
    if (previous) return previous;
    try {
      const { id, guard, statements } = await prepare();
      await store.batch([
        ...statements,
        sql(`INSERT INTO roast_save_requests (request_id, roast_id, input_json, valid)
             VALUES (?, ?, ?, ${guard.sql})`, key, id, payload, ...guard.values),
      ]);
      return roast(id);
    } catch (error) {
      const concurrent = await replay();
      if (concurrent) return concurrent;
      if (String(error).includes("roast_save_current") || String(error).includes("roast_record_history.roast_id"))
        throw new RoastBookError("INVALID_ACTION", "The plan or roast changed. Reload before saving.");
      throw error;
    }
  };

  const checkWeight = (green: number | null, roasted: number | null) => {
    if (roasted !== null && green !== null && roasted >= green)
      throw new RoastBookError("INVALID_ACTION", `Roasted weight must be less than ${green} g.`);
  };

  /** A finished roast keeps its weight, or says none was taken. */
  const checkWeightKept = (was: RoastRecord, roasted: number | null, notTaken: boolean, finishing: boolean) => {
    if (roasted !== null || notTaken) return;
    if (finishing && was.draft)
      throw new RoastBookError("INVALID_ACTION", "Enter the roasted weight, or mark it as not taken.");
    if (!was.draft && (was.roastedGrams !== null || was.weightNotTaken))
      throw new RoastBookError("INVALID_ACTION", "Mark the roasted weight as not taken to clear it.");
  };

  const correction = (was: RoastRecord, expected: number | undefined, at: string, changes: Statement[]) => {
    const revision = was.revision ?? 0;
    if (expected !== undefined && expected !== revision)
      throw new RoastBookError("INVALID_ACTION", "This roast changed. Reload before saving.");
    const statements = changes.length ? [
      sql(`INSERT INTO roast_record_history (roast_id, revision, recorded_at, previous_json)
        VALUES (?, ?, ?, json_set(?, '$.rawColours', json((
          SELECT json_group_array(json_object('id', id, 'value', value, 'scale', scale, 'device', device,
            'form', sample_form, 'measuredAt', measured_at, 'source', source_classification))
          FROM roast_colour_measurements WHERE roast_id = ?))))`,
        was.id, revision, at, JSON.stringify(was), was.id),
      ...changes,
      sql("UPDATE roast_core SET record_revision = record_revision + 1 WHERE roast_id = ? AND record_revision = ?", was.id, revision),
    ] : [];
    return {
      id: was.id, statements,
      guard: sql("EXISTS (SELECT 1 FROM roast_core WHERE roast_id = ? AND record_revision = ?)",
        was.id, revision + Number(changes.length > 0)),
    };
  };

  const cuppingQueueChange = (was: RoastRecord, skip: boolean | undefined): Statement[] =>
    skip === undefined || skip === was.skipCupping ? [] : [
      sql("UPDATE roast_core SET skip_cupping = ? WHERE roast_id = ?", Number(skip), was.id),
    ];

  const roasters = createRoasterRepository(store);
  const context = async (roasterId: string, input: SheetContext) => {
    const machine = (await roasters.list()).find(m => m.id === roasterId);
    if (!machine || machine.configRevision !== input.configRevision)
      throw new RoastBookError("INVALID_ACTION", "Controller settings changed. Review the current configuration.");
    const slot = machine.sizes.find(s => s.slotId === input.slotId);
    if (input.slotId !== null && !slot)
      throw new RoastBookError("INVALID_ACTION", "Select a current slot for this roaster or leave the batch unassigned.");
    return { ...input, nominalGrams: slot?.grams ?? null, machine: snapshotMachine(machine) };
  };

  /** The roaster's table for one batch size, as the plan a roast recorded from it is locked to. */
  const tablePlan = async (request: CreateRoastRecordRequest, table: NonNullable<CreateRoastRecordRequest["table"]>, at: string): Promise<Plan> => {
    const machine = await roasters.get(request.roasterId);
    const slot = machine.sizes.find(s => s.slotId === table.slotId);
    if (!slot) throw new RoastBookError("INVALID_ACTION", "This batch size is no longer on the roaster. Reload.");
    if ((slot.revision ?? 0) !== table.tableRevision || machine.configRevision !== table.configRevision)
      throw new RoastBookError("INVALID_ACTION", "The table or the roaster controls changed. Reload before saving.");
    if (!slot.rows?.length) throw new RoastBookError("INVALID_ACTION", `No table saved for ${slot.grams} g yet.`);
    const sheet = {
      ...await context(request.roasterId, {
        version: 2, slotId: slot.slotId!, objective: null, notes: "", maxDropC: null, experimental: false,
        configRevision: table.configRevision,
      }),
      tableRevision: table.tableRevision,
    };
    // The same check the Roasters page ran when the table was saved.
    const { errors } = needsTypedSheet(slot.rows) ? validateManualSheet(sheet.machine, slot.rows, slot.chargeC, null) : { errors: [] };
    if (errors.length) throw new RoastBookError("INVALID_ACTION", `Fix the ${slot.grams} g table on the Roasters page. ${errors.join(" ")}`);
    return {
      id: newId("plan"), origin: "GENERATED", revision: 0, lotId: request.lotId, roasterId: request.roasterId, grams: slot.grams,
      plannedFor: null, sourceKind: "DEFAULT", sourceRoastId: null, sourceRows: slot.rows, chargeC: slot.chargeC,
      rows: slot.rows, roastId: null, updatedAt: at, sheet,
    };
  };

  /** The coffee's saved profile, copied into a plan locked to the roast recorded from it. */
  const profilePlan = async (request: CreateRoastRecordRequest, roastId: string, at: string): Promise<Plan> => {
    const saved = await store.first<{ grams: number; name: string | null }>(sql(
      "SELECT grams, name FROM lot_profiles WHERE roast_id = ? AND lot_id = ? AND roaster_id = ?", roastId, request.lotId, request.roasterId));
    if (!saved) throw new RoastBookError("INVALID_ACTION", "That profile is gone or is for another coffee or roaster. Reload.");
    const from = await roast(roastId);
    const rows = withoutWhy(from.rows);
    // The charge it was roasted at, else the one it was planned at.
    const chargeC = from.chargeC ?? from.evidence?.plannedChargeC ?? null;
    const machine = await roasters.get(request.roasterId);
    const slotId = machine.sizes.find(s => s.grams === saved.grams)?.slotId ?? null;
    const sheet = needsTypedSheet(rows) ? await context(request.roasterId, {
      version: 2, slotId, objective: null, notes: "", maxDropC: null, experimental: false, configRevision: machine.configRevision!,
    }) : undefined;
    const { errors } = sheet ? validateManualSheet(sheet.machine, rows, chargeC, null) : { errors: [] };
    if (errors.length) throw new RoastBookError("INVALID_ACTION", `The profile no longer fits the roaster's controls. ${errors.join(" ")}`);
    return {
      id: newId("plan"), origin: "GENERATED", name: saved.name ?? from.number, revision: 0, lotId: request.lotId,
      roasterId: request.roasterId, grams: saved.grams, plannedFor: null, sourceKind: "PROFILE", sourceRoastId: roastId,
      sourceRows: rows, chargeC, rows, roastId: null, updatedAt: at, sheet,
    };
  };

  const planSheet = async (fields: PlanFields) => {
    if (!fields.sheet) {
      if (needsTypedSheet(fields.rows)) throw new RoastBookError("INVALID_ACTION", "Include the manual sheet and controller revision.");
      return null;
    }
    const sheet = await context(fields.roasterId, fields.sheet);
    const { errors } = validateManualSheet(sheet.machine, fields.rows, fields.chargeC, sheet.maxDropC);
    if (errors.length) throw new RoastBookError("INVALID_ACTION", errors.join(" "));
    return JSON.stringify(sheet);
  };

  const coreValues = (fields: RoastRecordFields, was: RoastRecord) => [
    fields.chargeGrams, fields.roastedGrams, fields.chargeC, fields.dropTempC,
    Number(was.dryEndSeconds !== fields.dryEndSeconds), fields.dryEndSeconds,
    fields.notes, fields.sourceKind, JSON.stringify(fields.sourceRows), JSON.stringify(fields.rows),
  ] as const;

  return {
    plan,

    /** Plans not yet recorded, newest first: one lot's, or every lot's. */
    openPlans: async (lotId?: string): Promise<Plan[]> =>
      (await store.all<PlanRow>(lotId === undefined
        ? sql("SELECT * FROM roast_plans WHERE roast_id IS NULL AND origin = 'USER' ORDER BY updated_at DESC, id DESC")
        : sql("SELECT * FROM roast_plans WHERE lot_id = ? AND roast_id IS NULL AND origin = 'USER' ORDER BY updated_at DESC, id DESC", lotId),
      )).map(toPlan),

    createPlan: async (fields: PlanFields): Promise<Plan> => {
      await requireLotAndRoaster(fields.lotId, fields.roasterId);
      const id = newId("plan");
      await store.batch([sql(
        `INSERT INTO roast_plans (id, lot_id, roaster_id, grams, planned_for, source_kind, source_roast_id,
          source_rows_json, charge_c, rows_json, roast_id, updated_at, sheet_json, targets_json, milestones_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        id, fields.lotId, fields.roasterId, fields.grams, fields.plannedFor, fields.sourceKind, fields.sourceRoastId,
        JSON.stringify(fields.sourceRows), fields.chargeC, JSON.stringify(fields.rows), now(), await planSheet(fields), targetsJson(fields.targets),
        milestonesJson(fields.milestones),
      )]);
      return plan(id);
    },

    savePlan: async (id: string, fields: PlanFields): Promise<Plan> => {
      const was = await plan(id);
      if (was.sheet && (!fields.sheet || fields.revision === undefined))
        throw new RoastBookError("INVALID_ACTION", "Reload to preserve the manual sheet.");
      if (fields.revision !== undefined && fields.revision !== was.revision)
        throw new RoastBookError("INVALID_ACTION", "This plan changed. Reload before editing.");
      if (was.roastId !== null) throw new RoastBookError("INVALID_ACTION", "This plan is locked. Its roast is recorded.");
      await requireLotAndRoaster(fields.lotId, fields.roasterId);
      await store.batch([sql(
        `UPDATE roast_plans SET lot_id = ?, roaster_id = ?, grams = ?, planned_for = ?, source_kind = ?, source_roast_id = ?,
          source_rows_json = ?, charge_c = ?, rows_json = ?, updated_at = ?, sheet_json = ?, targets_json = ?, milestones_json = ?, revision = revision + 1 WHERE id = ? AND roast_id IS NULL AND revision = ?`,
        fields.lotId, fields.roasterId, fields.grams, fields.plannedFor, fields.sourceKind, fields.sourceRoastId,
        JSON.stringify(fields.sourceRows), fields.chargeC, JSON.stringify(fields.rows), now(), await planSheet(fields), targetsJson(fields.targets), milestonesJson(fields.milestones), id, was.revision!,
      )]);
      const saved = await plan(id);
      if (saved.roastId !== null || saved.revision !== was.revision! + 1 || saved.chargeC !== fields.chargeC ||
          JSON.stringify(saved.rows) !== JSON.stringify(fields.rows))
        throw new RoastBookError("INVALID_ACTION", "This plan changed. Reload before editing.");
      return saved;
    },

    roast,

    /** Recorded roasts, or with `drafts` the quick-recorded ones still pending. */
    roasts: async (filter: { lotId?: string; drafts?: boolean } = {}): Promise<RoastSummary[]> => {
      const status = filter.drafts === true ? "r.status = 'DRAFT'" : "r.status NOT IN ('DRAFT', 'ABORTED')";
      return (filter.lotId === undefined
        ? await store.all<RoastRow>(sql(`${SELECT_ROAST} WHERE ${status} ${ORDER}`))
        : await store.all<RoastRow>(sql(`${SELECT_ROAST} WHERE ${status} AND rc.green_lot_id = ? ${ORDER}`, filter.lotId))
      ).map(toSummary);
    },

    /**
     * Quick record: a draft with its lot, green weight and time. The charge comes
     * off the lot's stock, and the plan, if there is one, is locked in the same
     * write. Keep the source separate until execution has been reviewed.
     */
    createRoast: (request: CreateRoastRecordRequest) => write(request.requestId, ["create", request], async () => {
      await requireLotAndRoaster(request.lotId, request.roasterId);
      if ([request.table, request.profile, request.planId].filter(source => source != null).length > 1)
        throw new RoastBookError("INVALID_ACTION", "Record from one of the table, a profile or a plan.");
      const at = now();
      const generated = request.table ? await tablePlan(request, request.table, at)
        : request.profile ? await profilePlan(request, request.profile.roastId, at) : null;
      const from = generated ?? (request.planId === null ? null : await plan(request.planId));
      if (from && !generated) {
        if (from.roastId || from.lotId !== request.lotId || from.roasterId !== request.roasterId ||
            request.planRevision !== from.revision)
          throw new RoastBookError("INVALID_ACTION", "This plan is locked, changed or for another roast. Reload or record without a plan.");
        if (from.grams !== request.chargeGrams && !request.confirmWeightDifference)
          throw new RoastBookError("INVALID_ACTION", "Confirm the different weight or record without a plan.");
      }
      let sheet = from?.sheet;
      if (sheet && !generated) {
        await context(request.roasterId, sheet);
        if (request.slotId !== undefined && request.slotId !== sheet.slotId)
          throw new RoastBookError("INVALID_ACTION", "The slot differs from the selected plan.");
      } else if (!sheet && (request.slotId || request.objective)) {
        const machine = await roasters.get(request.roasterId);
        sheet = await context(request.roasterId, {
          version: 2, slotId: request.slotId ?? null, notes: "", experimental: false, maxDropC: null,
          objective: request.objective ?? null, configRevision: machine.configRevision!,
        });
      }
      const followed = request.followed ?? "UNSURE";
      if (followed !== "UNSURE" && !from)
        throw new RoastBookError("INVALID_ACTION", "Say what was followed only for a roast recorded from a table or plan.");
      if (request.rows && followed !== "CHANGED")
        throw new RoastBookError("INVALID_ACTION", "Send the roasted table only when it changed.");
      const mode = followed === "TABLE" ? "FOLLOWED" : followed === "CHANGED" ? "CHANGED" : "UNKNOWN";
      const checked = from && mode !== "UNKNOWN"
        ? checkReview({ mode, linked: true, sourceRows: from.rows, rows: request.rows ?? [], observations: [] })
        : { rows: [] };
      if ("error" in checked) throw new RoastBookError("INVALID_ACTION", checked.error);
      const roasted = request.roastedGrams ?? null;
      checkWeight(request.chargeGrams, roasted);
      const id = newId("roast");
      const evidence = ExecutionEvidenceSchema.parse({
        version: 1, mode, states: { chargeGrams: "CONFIRMED", ...(roasted === null ? {} : { roastedGrams: "CONFIRMED" }) },
        observations: [], plannedChargeC: from?.chargeC ?? null, planRevision: from?.revision ?? null,
        reviewedAt: mode === "UNKNOWN" ? null : at, dryEndCleared: false,
        weightReview: !!from && from.grams !== request.chargeGrams && !request.confirmWeightDifference,
      });
      return {
        id,
        guard: generated
          ? request.table ? sql(`EXISTS (SELECT 1 FROM machine_batch_sizes WHERE slot_id = ? AND revision = ?)
              AND EXISTS (SELECT 1 FROM machines WHERE id = ? AND config_revision = ?)`,
            request.table.slotId, request.table.tableRevision, request.roasterId, request.table.configRevision)
            : sql("EXISTS (SELECT 1 FROM lot_profiles WHERE roast_id = ?)", request.profile!.roastId)
          : from ? sql("EXISTS (SELECT 1 FROM roast_plans WHERE id = ? AND roast_id = ? AND revision = ?)",
            from.id, id, from.revision!) : sql("1"),
        statements: [
          sql("INSERT INTO roasts (id, status) VALUES (?, 'DRAFT')", id),
          sql(
            `INSERT INTO roast_core (roast_id, batch, roast_date, roasted_at, green_lot_id, roaster_id, green_in_grams, roasted_out_grams,
              notes, sheet_source_kind, sheet_source_rows_json, as_roasted_rows_json, plan_id, execution_json, sheet_json, intended_grams,
              source_classification, created_at, skip_cupping)
             VALUES (?, (SELECT printf('%02d', COALESCE(MAX(CAST(batch AS INTEGER)), 0)+1) FROM roast_core),
               ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, 'MANUALLY_ATTESTED_REAL', ?, ?)`,
            id, request.roastDate, request.roastedAt, request.lotId, request.roasterId, request.chargeGrams, roasted,
            from ? "PLAN" : null, from ? JSON.stringify(from.rows) : null, JSON.stringify(checked.rows), from?.id ?? null,
            JSON.stringify(evidence), sheet ? JSON.stringify(sheet) : null, from?.grams ?? sheet?.nominalGrams ?? null, at,
            Number(request.skipCupping === true),
          ),
          sql("INSERT INTO empirical_roasts (roast_id, source_classification, execution, corrections_json) VALUES (?, 'MANUALLY_ATTESTED_REAL', NULL, '[]')", id),
          ...(generated ? [sql(
            `INSERT INTO roast_plans (id, lot_id, roaster_id, grams, planned_for, source_kind, source_roast_id,
              source_rows_json, charge_c, rows_json, roast_id, updated_at, sheet_json, origin, name)
             VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'GENERATED', ?)`,
            generated.id, request.lotId, request.roasterId, generated.grams, generated.sourceKind, generated.sourceRoastId,
            JSON.stringify(generated.rows), generated.chargeC, JSON.stringify(generated.rows), id, at,
            generated.sheet ? JSON.stringify(generated.sheet) : null, generated.name ?? null,
          )] : from ? [sql("UPDATE roast_plans SET roast_id = ?, updated_at = ? WHERE id = ? AND roast_id IS NULL AND revision = ?",
            id, at, from.id, from.revision!)] : []),
          sql("UPDATE machines SET last_used_at = ? WHERE id = ?", at, request.roasterId),
        ],
      };
    }),

    saveRoast: (id: string, request: SaveRoastRecordRequest) => write(request.requestId, ["record", id, request], async () => {
      const was = await roast(id);
      const at = now();
      const linked = was.planId ? await plan(was.planId) : null;
      const { finish, review, revision, confirmWeightDifference, weightNotTaken, skipCupping, ...fields } = request;
      checkWeight(fields.chargeGrams, fields.roastedGrams);
      const notTaken = fields.roastedGrams === null && (weightNotTaken ?? was.weightNotTaken === true);
      checkWeightKept(was, fields.roastedGrams, notTaken, finish);
      const previous = was.evidence;
      if (review && revision === undefined && was.revision !== 0)
        throw new RoastBookError("INVALID_ACTION", "Reload this roast to review the current revision.");
      if (previous?.reviewedAt && (!review || revision === undefined))
        throw new RoastBookError("INVALID_ACTION", "Reload to preserve the reviewed execution.");
      const mode = review?.mode ?? "UNKNOWN";
      if (linked) {
        fields.sourceKind = "PLAN";
        fields.sourceRows = linked.rows;
      }
      const checked = checkReview({ mode, linked: !!linked && linked.roastId === id,
        sourceRows: fields.sourceRows, rows: fields.rows, observations: review?.observations ?? [] });
      if ("error" in checked) throw new RoastBookError("INVALID_ACTION", checked.error);
      fields.rows = checked.rows;
      if (review?.completeManualSheet && (!fields.rows.length || linked || mode !== "PARTIAL"))
        throw new RoastBookError("INVALID_ACTION", "Confirm only a manually entered sheet.");
      const evidence = ExecutionEvidenceSchema.parse({
        session: review?.session === undefined ? previous?.session : review.session,
        method: review?.method, program: review?.method === "PROGRAM" ? review.program : undefined,
        version: 1, mode, states: { ...previous?.states, ...review?.states },
        observations: review?.observations ?? previous?.observations ?? [],
        completeManualSheet: !linked && mode === "PARTIAL" && review?.completeManualSheet === true,
        sourceRefs: review?.sourceRefs ?? previous?.sourceRefs,
        plannedChargeC: previous?.plannedChargeC ?? linked?.chargeC ?? null,
        planRevision: previous?.planRevision ?? linked?.revision ?? null,
        reviewedAt: previous?.reviewedAt ?? null,
        dryEndCleared: fields.dryEndSeconds === null && (was.dryEndSeconds !== null || previous?.dryEndCleared === true),
        weightReview: !!linked && fields.chargeGrams !== linked.grams && !confirmWeightDifference &&
          (was.chargeGrams !== fields.chargeGrams || previous?.weightReview === true),
      });
      const extra = {
        dryEndTempC: fields.dryEndTempC === undefined ? was.dryEndTempC : fields.dryEndTempC,
        firstCrackTempC: fields.firstCrackTempC === undefined ? was.firstCrackTempC : fields.firstCrackTempC,
        turningPointSeconds: fields.turningPointSeconds === undefined ? was.turningPointSeconds : fields.turningPointSeconds,
        turningPointTempC: fields.turningPointTempC === undefined ? was.turningPointTempC : fields.turningPointTempC,
      };
      const measured = { ...fields, ...extra };
      for (const key of ["chargeC","chargeGrams","roastedGrams","dropTempC","firstCrackSeconds","dryEndSeconds",
        "dropSeconds","dryEndTempC","firstCrackTempC","turningPointTempC","turningPointSeconds"] as const) {
        if (measured[key] == null) delete evidence.states[key];
        else if (evidence.states[key] === "COPIED")
          throw new RoastBookError("INVALID_ACTION", "Keep copied values in the plan until confirmed or estimated.");
        else if (measured[key] !== was[key] && !review?.states[key]) evidence.states[key] = "UNKNOWN";
      }
      for (const key of ["bean", "ground"] as const) {
        if (fields.colour[key] === null) delete evidence.states[key];
        else if (evidence.states[key] === "COPIED")
          throw new RoastBookError("INVALID_ACTION", "Confirm or estimate the colour measurement.");
        else if (fields.colour[key] !== was.colour[key] && !review?.states[key]) evidence.states[key] = "UNKNOWN";
      }
      const changed = JSON.stringify(evidence) !== JSON.stringify(previous) || notTaken !== (was.weightNotTaken === true) ||
        Object.entries(measured).some(([key, value]) => key !== "requestId" &&
          JSON.stringify(was[key as keyof RoastRecord]) !== JSON.stringify(value));
      if (review && changed) evidence.reviewedAt = at;
      return correction(was, revision, at, [
        ...cuppingQueueChange(was, skipCupping),
        ...(changed ? [
          sql("UPDATE roast_core SET weight_status = ? WHERE roast_id = ?", notTaken ? "NOT_TAKEN" : null, id),
          sql(`UPDATE roast_core SET green_in_grams = ?, roasted_out_grams = ?, charge_temp_c = ?, drop_temp_c = ?,
            dry_end_seconds = CASE WHEN ? THEN ? ELSE dry_end_seconds END, notes = ?, sheet_source_kind = ?, sheet_source_rows_json = ?, as_roasted_rows_json = ?,
            dry_end_temp_c = ?, first_crack_temp_c = ?, turning_point_seconds = ?, turning_point_temp_c = ?, execution_json = ?
            WHERE roast_id = ?`, ...coreValues(fields, was), extra.dryEndTempC ?? null, extra.firstCrackTempC ?? null,
            extra.turningPointSeconds ?? null, extra.turningPointTempC ?? null, JSON.stringify(evidence), id),
          ...milestoneStatements(id, was, fields, at),
          ...colourStatements(id, was, fields, at),
        ] : []),
        ...(finish && was.draft ? [sql("UPDATE roasts SET status = 'RESTING' WHERE id = ? AND status = 'DRAFT'", id)] : []),
      ]);
    }),

    saveRoastedWeight: (id: string, roastedGrams: number | null, requestId?: string, revision?: number, notTaken = false) =>
      write(requestId, ["weight", id, roastedGrams, revision, ...(notTaken ? ["not taken"] : [])], async () => {
        const was = await roast(id);
        if (was.evidence?.reviewedAt && revision === undefined)
          throw new RoastBookError("INVALID_ACTION", "Reload this roast before changing its weight.");
        checkWeight(was.chargeGrams, roastedGrams);
        checkWeightKept(was, roastedGrams, notTaken, false);
        const evidence = was.evidence ? structuredClone(was.evidence) : {
          version: 1, mode: "UNKNOWN", states: {} as Record<string, string>, observations: [],
          planRevision: null, plannedChargeC: null, reviewedAt: null, dryEndCleared: false, weightReview: false,
        };
        if (roastedGrams === null) delete evidence.states.roastedGrams;
        else evidence.states.roastedGrams = "CONFIRMED";
        return correction(was, revision, now(),
          was.roastedGrams === roastedGrams && (was.weightNotTaken === true) === notTaken ? [] : [
            sql("UPDATE roast_core SET roasted_out_grams = ?, weight_status = ?, execution_json = ? WHERE roast_id = ?",
              roastedGrams, notTaken ? "NOT_TAKEN" : null, JSON.stringify(evidence), id),
          ]);
      }),

    /**
     * For a roast recorded before tables: says it followed the steps it ran.
     * Its own steps become a plan for its batch size, locked to it, so it can
     * be compared with other roasts of that table.
     */
    linkSteps: (id: string, request: LinkStepsRequest) => write(request.requestId, ["link", id, request], async () => {
      const was = await roast(id);
      if (was.draft) throw new RoastBookError("INVALID_ACTION", "Finish this roast before linking its steps.");
      if (was.planId || (was.sourceKind !== null && was.sourceKind !== "BLANK"))
        throw new RoastBookError("INVALID_ACTION", "This roast already has steps it was roasted from.");
      if (!was.roasterId || was.rows.length === 0) throw new RoastBookError("INVALID_ACTION", "This roast has no steps to link.");
      const machine = await roasters.get(was.roasterId);
      const slot = machine.sizes.find(s => s.slotId === request.slotId);
      if (!slot) throw new RoastBookError("INVALID_ACTION", "This batch size is not on the roast's roaster.");
      const rows = was.rows.map(({ why: _why, ...row }) => row);
      const checked = checkReview({ mode: "FOLLOWED", linked: true, sourceRows: rows, rows: was.rows, observations: was.evidence?.observations ?? [] });
      if ("error" in checked) throw new RoastBookError("INVALID_ACTION", checked.error);
      const sheet = await context(was.roasterId, {
        version: 2, slotId: slot.slotId!, objective: null, notes: "", maxDropC: null, experimental: false,
        configRevision: machine.configRevision!,
      });
      const at = now();
      const evidence = ExecutionEvidenceSchema.parse({
        ...(was.evidence ?? { version: 1, states: {}, observations: [], dryEndCleared: false, weightReview: false }),
        mode: "FOLLOWED", plannedChargeC: request.plannedChargeC, planRevision: 0, reviewedAt: at,
      });
      const planId = newId("plan");
      return correction(was, request.revision, at, [
        sql(`INSERT INTO roast_plans (id, lot_id, roaster_id, grams, planned_for, source_kind, source_roast_id,
            source_rows_json, charge_c, rows_json, roast_id, updated_at, sheet_json, origin)
           VALUES (?, ?, ?, ?, NULL, 'ROAST', ?, ?, ?, ?, ?, ?, ?, 'GENERATED')`,
          planId, was.lotId, was.roasterId, slot.grams, id, JSON.stringify(rows), request.plannedChargeC, JSON.stringify(rows), id, at,
          JSON.stringify(sheet)),
        sql(`UPDATE roast_core SET plan_id = ?, sheet_source_kind = 'PLAN', sheet_source_rows_json = ?, as_roasted_rows_json = ?,
            sheet_json = ?, execution_json = ?, intended_grams = COALESCE(intended_grams, ?) WHERE roast_id = ? AND plan_id IS NULL`,
          planId, JSON.stringify(rows), JSON.stringify(checked.rows), JSON.stringify(sheet), JSON.stringify(evidence), slot.grams, id),
      ]);
    }),

    /**
     * Deletes a roast and everything recorded about it. Its charge goes back
     * into the lot's stock and its plan opens again, or goes with it when it
     * was copied from the roaster's table. Marking it ABORTED first
     * is what lets its photos go (see migrations/0008_quick_record.sql). Old
     * comparisons and experiments that name it go too.
     */
    deleteRoast: async (id: string): Promise<void> => {
      await roast(id);
      await store.batch([
        sql("UPDATE roasts SET status = 'ABORTED' WHERE id = ? AND status != 'DRAFT'", id),
        sql("UPDATE roast_plans SET roast_id = NULL, updated_at = ? WHERE roast_id = ? AND origin = 'USER'", now(), id),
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
        sql("UPDATE roast_save_requests SET input_json = '' WHERE roast_id = ?", id),
        sql("DELETE FROM roast_core WHERE roast_id = ?", id),
        sql("DELETE FROM roast_plans WHERE roast_id = ? AND origin = 'GENERATED'", id),
        sql("DELETE FROM roasts WHERE id = ?", id),
      ]);
    },

    /** Names the profile the roast ran; empty goes back to its plan's name, if any. */
    saveProfileName: async (id: string, name: string): Promise<RoastRecord> => {
      await roast(id);
      await store.batch([sql("UPDATE roast_core SET profile_name = ? WHERE roast_id = ?", name.trim() || null, id)]);
      return roast(id);
    },

    saveNextRoast: async (id: string, nextRoast: string): Promise<RoastRecord> => {
      await roast(id);
      await store.batch([sql("UPDATE roast_core SET next_roast = ? WHERE roast_id = ?", nextRoast.trim() || null, id)]);
      return roast(id);
    },

    saveCuppingQueue: (id: string, skip: boolean, revision: number) =>
      write(undefined, ["cupping-queue", id, skip, revision], async () => {
        const was = await roast(id);
        return correction(was, revision, now(), cuppingQueueChange(was, skip));
      }),

    saveCuppingDraft: async (id: string, draft: CuppingDraft): Promise<RoastRecord> => {
      const was = await roast(id);
      if (was.draft) throw new RoastBookError("INVALID_ACTION", "Finish this roast before cupping it.");
      const stored: CuppingDraft = { ...draft, updatedAt: now() };
      await store.batch([sql("UPDATE roast_core SET cupping_draft_json = ? WHERE roast_id = ?", JSON.stringify(stored), id)]);
      return roast(id);
    },

    clearCuppingDraft: async (id: string): Promise<RoastRecord> => {
      await roast(id);
      await store.batch([sql("UPDATE roast_core SET cupping_draft_json = NULL WHERE roast_id = ?", id)]);
      return roast(id);
    },

    /** One cupping per roast: saving again replaces it. */
    saveCupping: async (id: string, request: SaveCuppingRequest): Promise<RoastRecord> => {
      const was = await roast(id);
      if (was.draft) throw new RoastBookError("INVALID_ACTION", "Finish this roast before cupping it.");
      const { nextRoast, colour, ...form } = request;
      if (restDays(was.roastDate, form.cuppedOn) === null)
        throw new RoastBookError("INVALID_ACTION", "The cupping date is before the roast date.");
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
      // Cupping again on another day keeps the earlier cupping; the same day is a correction.
      const keep = was.cupping !== null && was.cupping.cuppedOn !== form.cuppedOn;
      // A typed Agtron counts as measured; a cleared one drops its state.
      const evidence = colour && was.evidence ? structuredClone(was.evidence) : null;
      if (colour && evidence)
        for (const key of ["bean", "ground"] as const) {
          if (colour[key] === null) delete evidence.states[key];
          else if (colour[key] !== was.colour[key]) evidence.states[key] = "CONFIRMED";
        }
      const at = now();
      await store.batch([
        ...(colour ? colourStatements(id, was, { colour }, at) : []),
        ...(evidence ? [sql("UPDATE roast_core SET execution_json = ? WHERE roast_id = ?", JSON.stringify(evidence), id)] : []),
        ...(keep ? [sql("INSERT INTO cupping_history (roast_id, replaced_at, cupping_json) VALUES (?, ?, ?)",
          id, at, JSON.stringify(was.cupping))] : []),
        sql("UPDATE roast_core SET cupping_json = ?, cupping_draft_json = NULL, skip_cupping = 0, next_roast = ? WHERE roast_id = ?", JSON.stringify(cupping), nextRoast.trim() || null, id),
        sql("UPDATE roasts SET status = 'CUPPED' WHERE id = ? AND status != 'CUPPED'", id),
      ]);
      return roast(id);
    },

    /** One profile per lot, roaster and batch size: saving another replaces it. */
    saveProfile: async (id: string, name: string): Promise<RoastRecord> => {
      const was = await roast(id);
      if (was.roasterId === null || was.chargeGrams === null)
        throw new RoastBookError("INVALID_ACTION", "Enter the charge weight before saving this roast as a profile.");
      // Keyed by the batch size the roast was made for, so 833.4 g on the scale stays an 833 g profile.
      const grams = was.sheet?.nominalGrams ?? was.intendedGrams ?? was.chargeGrams;
      await store.batch([sql(
        `INSERT INTO lot_profiles (lot_id, roaster_id, grams, roast_id, name) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (lot_id, roaster_id, grams) DO UPDATE SET roast_id = excluded.roast_id, name = excluded.name`,
        was.lotId, was.roasterId, grams, id, name,
      )]);
      return roast(id);
    },

    profiles: async (lotId: string): Promise<LotProfile[]> => {
      const saved = await store.all<{ roaster_id: string; grams: number; roast_id: string; name: string | null }>(sql(
        "SELECT roaster_id, grams, roast_id, name FROM lot_profiles WHERE lot_id = ? ORDER BY grams DESC", lotId,
      ));
      return Promise.all(saved.map(async (profile) => {
        const from = await roast(profile.roast_id);
        return {
          name: profile.name ?? from.number,
          lotId,
          roasterId: profile.roaster_id,
          grams: profile.grams,
          roastId: from.id,
          roastNumber: from.number,
          chargeC: from.chargeC ?? from.evidence?.plannedChargeC ?? null,
          rows: withoutWhy(from.rows),
          firstCrackSeconds: from.firstCrackSeconds,
          dropSeconds: from.dropSeconds,
        };
      }));
    },
  };
};

export type RoastBookRepository = ReturnType<typeof createRoastBookRepository>;
