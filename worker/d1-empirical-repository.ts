import type {
  DeferredWorkItem,
  PersistedRoastEmpiricalOutcome,
  RoastAttachment,
  RoastColourMeasurement,
  RoastExperiment,
  RoastSourceAttestation,
} from "../src/entities/roast/empirical-outcome";
import type { RoastComparison } from "../src/entities/roast/roast-comparison";
import type { RoastExecutionValue } from "../src/entities/roast/execution";
import type { SourceClassification } from "../src/entities/roast/source-classification";
import { createEmpiricalService, type EmpiricalRepository } from "../api/empirical/service";
import { ConcurrentWriteConflict } from "../api/awaitable";
import { all, first, guard, statement } from "./d1";

interface EmpiricalRow {
  roast_id: string; source_classification: SourceClassification;
  execution: RoastExecutionValue | null; corrections_json: string;
  technical_json: string | null; descriptive_json: string | null; preference_json: string | null;
}
interface WorkRow {
  id: string; kind: DeferredWorkItem["kind"]; status: DeferredWorkItem["status"];
  created_at: string; actionable_at: string | null; completed_at: string | null;
  roast_id: string | null; lot_id: string | null; experiment_id: string | null; note: string | null;
}
interface ExperimentRow {
  id: string; hypothesis: string; baseline_roast_id: string; intended_change: string;
  roast_id: string | null; status: RoastExperiment["status"];
  conclusion: RoastExperiment["conclusion"]; conclusion_note: string | null;
  created_at: string; concluded_at: string | null; source_classification: SourceClassification;
}
interface ColourRow {
  id: string; roast_id: string; value: number; scale: string; device: string | null;
  sample_form: RoastColourMeasurement["sampleForm"]; measured_at: string;
  source_classification: SourceClassification;
}
interface AttachmentRow {
  id: string; roast_id: string; kind: RoastAttachment["kind"]; file_name: string;
  media_type: string; byte_size: number; content_hash: string | null; created_at: string;
  imported_at: string | null; source_classification: SourceClassification; storage_key: string | null;
}
interface AttestationRow {
  id: string; roast_id: string; previous_classification: SourceClassification;
  new_classification: SourceClassification; changed_at: string; note: string | null;
}
interface ComparisonRow {
  id: string; roast_a_id: string; roast_b_id: string;
  evaluation_method: RoastComparison["evaluationMethod"];
  blind_vs_known: RoastComparison["blindVsKnown"]; evaluated_at: string;
  result: RoastComparison["result"]; note: string | null; created_at: string;
}

const parse = <T>(raw: string | null): T | null => raw === null ? null : JSON.parse(raw) as T;
const outcome = (row: EmpiricalRow): PersistedRoastEmpiricalOutcome => ({
  roastId: row.roast_id, sourceClassification: row.source_classification,
  execution: row.execution, corrections: JSON.parse(row.corrections_json),
  technical: parse(row.technical_json), descriptive: parse(row.descriptive_json),
  preference: parse(row.preference_json),
});
const work = (row: WorkRow): DeferredWorkItem => ({
  id: row.id, kind: row.kind, status: row.status, createdAt: row.created_at,
  actionableAt: row.actionable_at, completedAt: row.completed_at,
  roastId: row.roast_id, lotId: row.lot_id, experimentId: row.experiment_id, note: row.note,
});
const experiment = (row: ExperimentRow): RoastExperiment => ({
  id: row.id, hypothesis: row.hypothesis, baselineRoastId: row.baseline_roast_id,
  intendedChange: row.intended_change, roastId: row.roast_id, status: row.status,
  conclusion: row.conclusion, conclusionNote: row.conclusion_note,
  createdAt: row.created_at, concludedAt: row.concluded_at,
  sourceClassification: row.source_classification,
});
const colour = (row: ColourRow): RoastColourMeasurement => ({
  id: row.id, roastId: row.roast_id, value: row.value, scale: row.scale,
  device: row.device, sampleForm: row.sample_form, measuredAt: row.measured_at,
  sourceClassification: row.source_classification,
});
const attachment = (row: AttachmentRow): RoastAttachment => ({
  id: row.id, roastId: row.roast_id, kind: row.kind, fileName: row.file_name,
  mediaType: row.media_type, byteSize: row.byte_size, contentHash: row.content_hash,
  createdAt: row.created_at, importedAt: row.imported_at,
  sourceClassification: row.source_classification, storageKey: row.storage_key,
});
const attestation = (row: AttestationRow): RoastSourceAttestation => ({
  id: row.id, roastId: row.roast_id, previousClassification: row.previous_classification,
  newClassification: row.new_classification, changedAt: row.changed_at, note: row.note,
});
const comparison = (row: ComparisonRow): RoastComparison => ({
  id: row.id, roastAId: row.roast_a_id, roastBId: row.roast_b_id,
  evaluationMethod: row.evaluation_method, blindVsKnown: row.blind_vs_known,
  evaluatedAt: row.evaluated_at, result: row.result, note: row.note, createdAt: row.created_at,
});

const itemInsert = (db: D1Database, item: DeferredWorkItem): D1PreparedStatement =>
  statement(db, `INSERT INTO deferred_work_items (
    id, kind, status, created_at, actionable_at, completed_at,
    roast_id, lot_id, experiment_id, note
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, item.id, item.kind, item.status,
  item.createdAt, item.actionableAt, item.completedAt, item.roastId, item.lotId,
  item.experimentId, item.note);

const itemComplete = (db: D1Database, item: DeferredWorkItem): D1PreparedStatement =>
  statement(db, `UPDATE deferred_work_items SET status = 'COMPLETED', completed_at = ?
    WHERE id = ? AND status = 'PENDING'`, item.completedAt, item.id);

export type EmpiricalField =
  | "execution"
  | "corrections"
  | "technical"
  | "descriptive"
  | "preference";

const changedFields = (
  before: PersistedRoastEmpiricalOutcome,
  after: PersistedRoastEmpiricalOutcome,
): EmpiricalField[] => {
  const changed: EmpiricalField[] = [];
  if (before.execution !== after.execution) changed.push("execution");
  if (JSON.stringify(before.corrections) !== JSON.stringify(after.corrections))
    changed.push("corrections");
  for (const field of ["technical", "descriptive", "preference"] as const)
    if (JSON.stringify(before[field]) !== JSON.stringify(after[field])) changed.push(field);
  return changed;
};

const empiricalUpdate = (
  db: D1Database,
  value: PersistedRoastEmpiricalOutcome,
  fields: readonly EmpiricalField[],
): D1PreparedStatement | null => {
  if (fields.length === 0) return null;
  const columns: Record<EmpiricalField, string> = {
    execution: "execution",
    corrections: "corrections_json",
    technical: "technical_json",
    descriptive: "descriptive_json",
    preference: "preference_json",
  };
  const encoded: Record<EmpiricalField, unknown> = {
    execution: value.execution,
    corrections: JSON.stringify(value.corrections),
    technical: value.technical === null ? null : JSON.stringify(value.technical),
    descriptive: value.descriptive === null ? null : JSON.stringify(value.descriptive),
    preference: value.preference === null ? null : JSON.stringify(value.preference),
  };
  return statement(db, `UPDATE empirical_roasts SET ${fields
    .map((field) => `${columns[field]} = ?`).join(", ")}
    WHERE roast_id = ? AND source_classification = ?`,
  ...fields.map((field) => encoded[field]), value.roastId, value.sourceClassification);
};

export interface EmpiricalSnapshot {
  roasts: PersistedRoastEmpiricalOutcome[];
  workItems: DeferredWorkItem[];
  experiments: RoastExperiment[];
  colours: RoastColourMeasurement[];
  attachments: RoastAttachment[];
  attestations: RoastSourceAttestation[];
  comparisons: RoastComparison[];
}

export class D1EmpiricalRepository {
  constructor(private readonly db: D1Database) {}

  async ensureRoast(roastId: string, source: SourceClassification): Promise<void> {
    await this.db.batch([
      statement(this.db, "INSERT OR IGNORE INTO roasts (id, status) VALUES (?, 'DRAFT')", roastId),
      statement(this.db, `INSERT OR IGNORE INTO empirical_roasts
        (roast_id, source_classification, execution, corrections_json,
         technical_json, descriptive_json, preference_json)
        VALUES (?, ?, NULL, '[]', NULL, NULL, NULL)`, roastId, source),
    ]);
  }

  async roast(roastId: string): Promise<PersistedRoastEmpiricalOutcome | null> {
    const row = await first<EmpiricalRow>(this.db, "SELECT * FROM empirical_roasts WHERE roast_id = ?", roastId);
    return row ? outcome(row) : null;
  }

  async roasts(): Promise<PersistedRoastEmpiricalOutcome[]> {
    return (await all<EmpiricalRow>(this.db, "SELECT * FROM empirical_roasts ORDER BY roast_id")).map(outcome);
  }

  async saveRoast(
    value: PersistedRoastEmpiricalOutcome,
    fields?: readonly EmpiricalField[],
  ): Promise<void> {
    if (!fields)
      throw new Error("D1 empirical writes must declare the fields they own.");
    const guardId = `empirical-${crypto.randomUUID()}`;
    const [assertState, removeGuard] = guard(this.db, guardId,
      "EXISTS (SELECT 1 FROM empirical_roasts WHERE roast_id = ? AND source_classification = ?)",
      value.roastId, value.sourceClassification);
    const update = empiricalUpdate(this.db, value, fields);
    try {
      await this.db.batch([assertState, ...(update ? [update] : []), removeGuard]);
    } catch (error) {
      const current = await first<{ source_classification: SourceClassification }>(
        this.db, "SELECT source_classification FROM empirical_roasts WHERE roast_id = ?",
        value.roastId);
      if (current && current.source_classification !== value.sourceClassification)
        throw new ConcurrentWriteConflict(
          `Roast ${value.roastId} empirical state changed while this request was being saved.`,
        );
      throw error;
    }
  }

  async attestSource(value: RoastSourceAttestation, item: DeferredWorkItem | null): Promise<void> {
    const guardId = `attest-${crypto.randomUUID()}`;
    const [assertState, removeGuard] = guard(this.db, guardId,
      `EXISTS (SELECT 1 FROM empirical_roasts WHERE roast_id = ? AND source_classification = ?)
       AND (? IS NULL OR EXISTS (SELECT 1 FROM deferred_work_items WHERE id = ? AND status = 'PENDING'))`,
      value.roastId, value.previousClassification, item?.id ?? null, item?.id ?? null);
    try {
      await this.db.batch([
        assertState,
        statement(this.db, `UPDATE empirical_roasts SET source_classification = ?
          WHERE roast_id = ? AND source_classification = ?`, value.newClassification,
          value.roastId, value.previousClassification),
        statement(this.db, `INSERT INTO roast_source_attestations (
          id, roast_id, previous_classification, new_classification, changed_at, note
        ) VALUES (?, ?, ?, ?, ?, ?)`, value.id, value.roastId, value.previousClassification,
        value.newClassification, value.changedAt, value.note),
        ...(item ? [itemComplete(this.db, item)] : []),
        removeGuard,
      ]);
    } catch (error) {
      const [current, currentItem] = await Promise.all([
        first<{ source_classification: SourceClassification }>(
          this.db, "SELECT source_classification FROM empirical_roasts WHERE roast_id = ?",
          value.roastId),
        item ? first<{ status: DeferredWorkItem["status"] }>(
          this.db, "SELECT status FROM deferred_work_items WHERE id = ?", item.id) : null,
      ]);
      if (current && current.source_classification !== value.previousClassification)
        throw new ConcurrentWriteConflict(
          `Roast ${value.roastId} source classification changed while this request was being saved.`,
        );
      if (currentItem && currentItem.status !== "PENDING")
        throw new ConcurrentWriteConflict(
          `Work item ${item!.id} changed while this request was being saved.`,
        );
      throw error;
    }
  }

  async attestationsForRoast(roastId: string): Promise<RoastSourceAttestation[]> {
    return (await all<AttestationRow>(this.db, `SELECT * FROM roast_source_attestations
      WHERE roast_id = ? ORDER BY changed_at, id`, roastId)).map(attestation);
  }

  async attestations(): Promise<RoastSourceAttestation[]> {
    return (await all<AttestationRow>(this.db, "SELECT * FROM roast_source_attestations ORDER BY changed_at, id")).map(attestation);
  }

  async insertWorkItem(item: DeferredWorkItem): Promise<void> { await itemInsert(this.db, item).run(); }
  async workItem(id: string): Promise<DeferredWorkItem | null> {
    const row = await first<WorkRow>(this.db, "SELECT * FROM deferred_work_items WHERE id = ?", id);
    return row ? work(row) : null;
  }
  async workItems(): Promise<DeferredWorkItem[]> {
    return (await all<WorkRow>(this.db, "SELECT * FROM deferred_work_items ORDER BY created_at, id")).map(work);
  }
  async workItemsForRoast(roastId: string): Promise<DeferredWorkItem[]> {
    return (await all<WorkRow>(this.db, `SELECT * FROM deferred_work_items
      WHERE roast_id = ? ORDER BY created_at, id`, roastId)).map(work);
  }

  async insertExperiment(value: RoastExperiment, task: DeferredWorkItem | null): Promise<void> {
    await this.db.batch([
      statement(this.db, `INSERT INTO experiments (
        id, hypothesis, baseline_roast_id, intended_change, roast_id, status,
        conclusion, conclusion_note, created_at, concluded_at, source_classification
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, value.id, value.hypothesis,
      value.baselineRoastId, value.intendedChange, value.roastId, value.status,
      value.conclusion, value.conclusionNote, value.createdAt, value.concludedAt,
      value.sourceClassification),
      ...(task ? [itemInsert(this.db, task)] : []),
    ]);
  }
  async experiment(id: string): Promise<RoastExperiment | null> {
    const row = await first<ExperimentRow>(this.db, "SELECT * FROM experiments WHERE id = ?", id);
    return row ? experiment(row) : null;
  }
  async experimentForRoast(roastId: string): Promise<RoastExperiment | null> {
    const row = await first<ExperimentRow>(this.db, `SELECT * FROM experiments
      WHERE roast_id = ? ORDER BY created_at, id`, roastId);
    return row ? experiment(row) : null;
  }
  async experiments(): Promise<RoastExperiment[]> {
    return (await all<ExperimentRow>(this.db, "SELECT * FROM experiments ORDER BY created_at, id")).map(experiment);
  }
  async concludeExperiment(value: RoastExperiment, item: DeferredWorkItem | null): Promise<void> {
    const guardId = `conclude-${crypto.randomUUID()}`;
    const [assertState, removeGuard] = guard(this.db, guardId,
      `EXISTS (SELECT 1 FROM experiments WHERE id = ? AND status = 'PENDING_CONCLUSION')
       AND (? IS NULL OR EXISTS (SELECT 1 FROM deferred_work_items WHERE id = ? AND status = 'PENDING'))`,
      value.id, item?.id ?? null, item?.id ?? null);
    try {
      await this.db.batch([
        assertState,
        statement(this.db, `UPDATE experiments SET status = ?, conclusion = ?, conclusion_note = ?, concluded_at = ?
          WHERE id = ? AND status = 'PENDING_CONCLUSION'`, value.status, value.conclusion,
          value.conclusionNote, value.concludedAt, value.id),
        ...(item ? [itemComplete(this.db, item)] : []), removeGuard,
      ]);
    } catch (error) {
      const current = await first<{ status: RoastExperiment["status"] }>(
        this.db, "SELECT status FROM experiments WHERE id = ?", value.id);
      if (current && current.status !== "PENDING_CONCLUSION")
        throw new ConcurrentWriteConflict(
          `Experiment ${value.id} changed while this request was being saved.`,
        );
      throw error;
    }
  }

  async insertColourAndCompleteWorkItem(value: RoastColourMeasurement, item: DeferredWorkItem): Promise<void> {
    await this.batchWithPending(`colour-${crypto.randomUUID()}`, item, [statement(this.db, `
      INSERT INTO roast_colour_measurements
        (id, roast_id, value, scale, device, sample_form, measured_at, source_classification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, value.id, value.roastId, value.value,
      value.scale, value.device, value.sampleForm, value.measuredAt, value.sourceClassification)]);
  }
  async coloursForRoast(roastId: string): Promise<RoastColourMeasurement[]> {
    return (await all<ColourRow>(this.db, `SELECT * FROM roast_colour_measurements
      WHERE roast_id = ? ORDER BY measured_at, id`, roastId)).map(colour);
  }
  async colours(): Promise<RoastColourMeasurement[]> {
    return (await all<ColourRow>(this.db, "SELECT * FROM roast_colour_measurements ORDER BY measured_at, id")).map(colour);
  }

  async saveOutcomeAndCompleteWorkItem(
    value: PersistedRoastEmpiricalOutcome,
    item: DeferredWorkItem,
    fields?: readonly EmpiricalField[],
  ): Promise<void> {
    if (!fields)
      throw new Error("D1 empirical writes must declare the fields they own.");
    const update = empiricalUpdate(this.db, value, fields);
    try {
      await this.batchWithPending(`outcome-${crypto.randomUUID()}`, item,
        update ? [update] : [],
        `EXISTS (SELECT 1 FROM empirical_roasts WHERE roast_id = ? AND source_classification = ?)`,
        value.roastId, value.sourceClassification);
    } catch (error) {
      if (error instanceof ConcurrentWriteConflict) throw error;
      const current = await first<{ source_classification: SourceClassification }>(
        this.db, "SELECT source_classification FROM empirical_roasts WHERE roast_id = ?",
        value.roastId);
      if (current && current.source_classification !== value.sourceClassification)
        throw new ConcurrentWriteConflict(
          `Roast ${value.roastId} empirical state changed while this request was being saved.`,
        );
      throw error;
    }
  }

  async insertComparison(value: RoastComparison, item: DeferredWorkItem | null): Promise<void> {
    const insert = statement(this.db, `INSERT INTO roast_comparisons (
      id, roast_a_id, roast_b_id, evaluation_method, blind_vs_known,
      evaluated_at, result, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, value.id, value.roastAId, value.roastBId,
    value.evaluationMethod, value.blindVsKnown, value.evaluatedAt, value.result,
    value.note, value.createdAt);
    if (item) await this.batchWithPending(`comparison-${crypto.randomUUID()}`, item, [insert]);
    else await insert.run();
  }
  async comparison(id: string): Promise<RoastComparison | null> {
    const row = await first<ComparisonRow>(this.db, "SELECT * FROM roast_comparisons WHERE id = ?", id);
    return row ? comparison(row) : null;
  }
  async comparisonsForRoast(roastId: string): Promise<RoastComparison[]> {
    return (await all<ComparisonRow>(this.db, `SELECT * FROM roast_comparisons
      WHERE roast_a_id = ? OR roast_b_id = ? ORDER BY evaluated_at, id`, roastId, roastId)).map(comparison);
  }
  async comparisons(): Promise<RoastComparison[]> {
    return (await all<ComparisonRow>(this.db, "SELECT * FROM roast_comparisons ORDER BY evaluated_at, id")).map(comparison);
  }

  async insertAttachment(value: RoastAttachment, item: DeferredWorkItem | null): Promise<void> {
    const insert = statement(this.db, `INSERT INTO roast_attachments (
      id, roast_id, kind, file_name, media_type, byte_size, content_hash,
      created_at, imported_at, source_classification, storage_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, value.id, value.roastId,
    value.kind, value.fileName, value.mediaType, value.byteSize, value.contentHash,
    value.createdAt, value.importedAt, value.sourceClassification, value.storageKey);
    if (item) await this.batchWithPending(`attachment-${crypto.randomUUID()}`, item, [insert]);
    else await insert.run();
  }
  async attachment(id: string): Promise<RoastAttachment | null> {
    const row = await first<AttachmentRow>(this.db, "SELECT * FROM roast_attachments WHERE id = ?", id);
    return row ? attachment(row) : null;
  }
  async attachmentsForRoast(roastId: string): Promise<RoastAttachment[]> {
    return (await all<AttachmentRow>(this.db, `SELECT * FROM roast_attachments
      WHERE roast_id = ? ORDER BY created_at, id`, roastId)).map(attachment);
  }
  async attachments(): Promise<RoastAttachment[]> {
    return (await all<AttachmentRow>(this.db, "SELECT * FROM roast_attachments ORDER BY created_at, id")).map(attachment);
  }

  async snapshot(): Promise<EmpiricalSnapshot> {
    const [roasts, workItems, experiments, colours, attachments, attestations, comparisons] =
      await Promise.all([this.roasts(), this.workItems(), this.experiments(), this.colours(),
        this.attachments(), this.attestations(), this.comparisons()]);
    return { roasts, workItems, experiments, colours, attachments, attestations, comparisons };
  }

  private async batchWithPending(
    guardId: string,
    item: DeferredWorkItem,
    writes: D1PreparedStatement[],
    extraCondition = "1",
    ...extraValues: unknown[]
  ): Promise<void> {
    const [assertState, removeGuard] = guard(this.db, guardId,
      `EXISTS (SELECT 1 FROM deferred_work_items WHERE id = ? AND status = 'PENDING')
       AND (${extraCondition})`, item.id, ...extraValues);
    try {
      await this.db.batch([assertState, ...writes, itemComplete(this.db, item), removeGuard]);
    } catch (error) {
      const current = await first<{ status: DeferredWorkItem["status"] }>(
        this.db, "SELECT status FROM deferred_work_items WHERE id = ?", item.id);
      if (current && current.status !== "PENDING")
        throw new ConcurrentWriteConflict(
          `Work item ${item.id} changed while this request was being saved.`,
        );
      throw error;
    }
  }
}

class BufferedRepository implements EmpiricalRepository {
  readonly pending: Array<() => Promise<void>> = [];
  private readonly roastMap: Map<string, PersistedRoastEmpiricalOutcome>;
  constructor(private readonly target: D1EmpiricalRepository, private readonly data: EmpiricalSnapshot) {
    this.roastMap = new Map(data.roasts.map((value) => [value.roastId, structuredClone(value)]));
  }
  ensureRoast(): void { throw new Error("ensureRoast is not an empirical service operation"); }
  roast(id: string) { return structuredClone(this.roastMap.get(id) ?? null); }
  saveRoast(value: PersistedRoastEmpiricalOutcome) {
    const before = this.roastMap.get(value.roastId)!;
    const fields = changedFields(before, value);
    this.roastMap.set(value.roastId, structuredClone(value));
    this.pending.push(() => this.target.saveRoast(value, fields));
  }
  attestSource(value: RoastSourceAttestation, item: DeferredWorkItem | null) {
    const current = this.roastMap.get(value.roastId)!;
    this.roastMap.set(value.roastId, { ...current, sourceClassification: value.newClassification });
    this.data.attestations.push(structuredClone(value));
    this.complete(item);
    this.pending.push(() => this.target.attestSource(value, item));
  }
  attestationsForRoast(id: string) { return this.data.attestations.filter((x) => x.roastId === id).map((x) => structuredClone(x)); }
  insertWorkItem(value: DeferredWorkItem) { this.data.workItems.push(structuredClone(value)); this.pending.push(() => this.target.insertWorkItem(value)); }
  workItem(id: string) { return structuredClone(this.data.workItems.find((x) => x.id === id) ?? null); }
  workItems() { return this.data.workItems.map((x) => structuredClone(x)); }
  workItemsForRoast(id: string) { return this.data.workItems.filter((x) => x.roastId === id).map((x) => structuredClone(x)); }
  insertExperiment(value: RoastExperiment, task: DeferredWorkItem | null) {
    this.data.experiments.push(structuredClone(value)); if (task) this.data.workItems.push(structuredClone(task));
    this.pending.push(() => this.target.insertExperiment(value, task));
  }
  experiment(id: string) { return structuredClone(this.data.experiments.find((x) => x.id === id) ?? null); }
  experimentForRoast(id: string) { return structuredClone(this.data.experiments.find((x) => x.roastId === id) ?? null); }
  concludeExperiment(value: RoastExperiment, item: DeferredWorkItem | null) {
    this.replace(this.data.experiments, value); this.complete(item);
    this.pending.push(() => this.target.concludeExperiment(value, item));
  }
  insertColourAndCompleteWorkItem(value: RoastColourMeasurement, item: DeferredWorkItem) {
    this.data.colours.push(structuredClone(value)); this.complete(item);
    this.pending.push(() => this.target.insertColourAndCompleteWorkItem(value, item));
  }
  coloursForRoast(id: string) { return this.data.colours.filter((x) => x.roastId === id).map((x) => structuredClone(x)); }
  saveOutcomeAndCompleteWorkItem(value: PersistedRoastEmpiricalOutcome, item: DeferredWorkItem) {
    const before = this.roastMap.get(value.roastId)!;
    const fields = changedFields(before, value);
    this.roastMap.set(value.roastId, structuredClone(value)); this.complete(item);
    this.pending.push(() => this.target.saveOutcomeAndCompleteWorkItem(value, item, fields));
  }
  insertComparison(value: RoastComparison, item: DeferredWorkItem | null) {
    this.data.comparisons.push(structuredClone(value)); this.complete(item);
    this.pending.push(() => this.target.insertComparison(value, item));
  }
  comparison(id: string) { return structuredClone(this.data.comparisons.find((x) => x.id === id) ?? null); }
  comparisonsForRoast(id: string) { return this.data.comparisons.filter((x) => x.roastAId === id || x.roastBId === id).map((x) => structuredClone(x)); }
  insertAttachment(value: RoastAttachment, item: DeferredWorkItem | null) {
    this.data.attachments.push(structuredClone(value)); this.complete(item);
    this.pending.push(() => this.target.insertAttachment(value, item));
  }
  attachment(id: string) { return structuredClone(this.data.attachments.find((x) => x.id === id) ?? null); }
  attachmentsForRoast(id: string) { return this.data.attachments.filter((x) => x.roastId === id).map((x) => structuredClone(x)); }
  private complete(item: DeferredWorkItem | null) {
    if (!item) return; this.replace(this.data.workItems, item);
  }
  private replace<T extends { id: string }>(values: T[], value: T) {
    const index = values.findIndex((x) => x.id === value.id);
    if (index >= 0) values[index] = structuredClone(value);
  }
}

export const createD1EmpiricalService = (
  repository: D1EmpiricalRepository,
  options: Parameters<typeof createEmpiricalService>[1] = {},
) => {
  const invoke = async <T>(action: (service: ReturnType<typeof createEmpiricalService>) => T): Promise<T> => {
    const buffered = new BufferedRepository(repository, await repository.snapshot());
    const result = action(createEmpiricalService(buffered, options));
    for (const persist of buffered.pending) await persist();
    return result;
  };
  return {
    createWorkItem: (...args: Parameters<ReturnType<typeof createEmpiricalService>["createWorkItem"]>) =>
      invoke((service) => service.createWorkItem(...args)),
    recordColour: (...args: Parameters<ReturnType<typeof createEmpiricalService>["recordColour"]>) =>
      invoke((service) => service.recordColour(...args)),
    saveOutcome: (...args: Parameters<ReturnType<typeof createEmpiricalService>["saveOutcome"]>) =>
      invoke((service) => service.saveOutcome(...args)),
    saveTaste: (...args: Parameters<ReturnType<typeof createEmpiricalService>["saveTaste"]>) =>
      invoke((service) => service.saveTaste(...args)),
    setExecution: (...args: Parameters<ReturnType<typeof createEmpiricalService>["setExecution"]>) =>
      invoke((service) => service.setExecution(...args)),
    setCorrections: (...args: Parameters<ReturnType<typeof createEmpiricalService>["setCorrections"]>) =>
      invoke((service) => service.setCorrections(...args)),
    createExperiment: (...args: Parameters<ReturnType<typeof createEmpiricalService>["createExperiment"]>) =>
      invoke((service) => service.createExperiment(...args)),
    concludeExperiment: (...args: Parameters<ReturnType<typeof createEmpiricalService>["concludeExperiment"]>) =>
      invoke((service) => service.concludeExperiment(...args)),
    attestSource: (...args: Parameters<ReturnType<typeof createEmpiricalService>["attestSource"]>) =>
      invoke((service) => service.attestSource(...args)),
    createComparison: (...args: Parameters<ReturnType<typeof createEmpiricalService>["createComparison"]>) =>
      invoke((service) => service.createComparison(...args)),
    attach: (...args: Parameters<ReturnType<typeof createEmpiricalService>["attach"]>) =>
      invoke((service) => service.attach(...args)),
  };
};
