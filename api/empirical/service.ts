import type { RoastCorrection } from "../../src/entities/roast/control-sequence";
import type {
  DeferredWorkItem,
  DeferredWorkItemKind,
  PersistedRoastEmpiricalOutcome,
  RoastAttachment,
  RoastColourMeasurement,
  RoastExperiment,
  RoastSourceAttestation,
} from "../../src/entities/roast/empirical-outcome";
import type { RoastComparison } from "../../src/entities/roast/roast-comparison";
import type { RoastExecutionValue } from "../../src/entities/roast/execution";
import type {
  DescriptiveSensoryResult,
  SensoryPreferenceAssessment,
} from "../../src/entities/roast/sensory-outcome";
import type { SourceClassification } from "../../src/entities/roast/source-classification";
import type { TechnicalRoastAssessment } from "../../src/entities/roast/technical-assessment";

export type OutcomeAxisUpdate =
  | { axis: "TECHNICAL"; value: TechnicalRoastAssessment }
  | { axis: "DESCRIPTIVE"; value: DescriptiveSensoryResult }
  | { axis: "PREFERENCE"; value: SensoryPreferenceAssessment };

/**
 * Everything the empirical layer needs to persist, and nothing about HOW.
 *
 * The paired `…AndCompleteWorkItem` methods exist because those really are one
 * user action: saving a comparison that a task asked for must not be able to
 * leave the comparison stored and the task still shouting for it, in either
 * direction. Their single-argument siblings are the same operation with no task
 * involved, which is an ordinary and equally valid case.
 */
export interface EmpiricalRepository {
  ensureRoast(roastId: string, source: SourceClassification): void;
  roast(roastId: string): PersistedRoastEmpiricalOutcome | null;
  saveRoast(outcome: PersistedRoastEmpiricalOutcome): void;

  /**
   * Reclassify AND record why, together. There is deliberately no way to change
   * a classification without leaving the audit row behind it.
   */
  attestSource(
    attestation: RoastSourceAttestation,
    item: DeferredWorkItem | null,
  ): void;
  attestationsForRoast(roastId: string): RoastSourceAttestation[];

  insertWorkItem(item: DeferredWorkItem): void;
  workItem(id: string): DeferredWorkItem | null;
  workItems(): DeferredWorkItem[];
  workItemsForRoast(roastId: string): DeferredWorkItem[];

  insertExperiment(
    experiment: RoastExperiment,
    conclusionTask: DeferredWorkItem | null,
  ): void;
  experiment(id: string): RoastExperiment | null;
  experimentForRoast(roastId: string): RoastExperiment | null;
  concludeExperiment(
    experiment: RoastExperiment,
    item: DeferredWorkItem | null,
  ): void;

  insertColourAndCompleteWorkItem(
    colour: RoastColourMeasurement,
    item: DeferredWorkItem,
  ): void;
  coloursForRoast(roastId: string): RoastColourMeasurement[];

  saveOutcomeAndCompleteWorkItem(
    outcome: PersistedRoastEmpiricalOutcome,
    item: DeferredWorkItem,
  ): void;

  insertComparison(
    comparison: RoastComparison,
    item: DeferredWorkItem | null,
  ): void;
  comparison(id: string): RoastComparison | null;
  comparisonsForRoast(roastId: string): RoastComparison[];

  insertAttachment(
    attachment: RoastAttachment,
    item: DeferredWorkItem | null,
  ): void;
  attachment(id: string): RoastAttachment | null;
  attachmentsForRoast(roastId: string): RoastAttachment[];
}

export class EmpiricalRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmpiricalRefusal";
  }
}

const requireRoast = (
  repository: EmpiricalRepository,
  roastId: string,
): PersistedRoastEmpiricalOutcome => {
  const roast = repository.roast(roastId);
  if (!roast) throw new EmpiricalRefusal(`No empirical roast ${roastId}.`);
  return roast;
};

const requirePendingTask = (
  repository: EmpiricalRepository,
  taskId: string,
  kind: DeferredWorkItemKind,
  roastId?: string,
  experimentId?: string,
): DeferredWorkItem => {
  const item = repository.workItem(taskId);
  if (!item) throw new EmpiricalRefusal(`No work item ${taskId}.`);
  if (item.status !== "PENDING")
    throw new EmpiricalRefusal(`Work item ${taskId} is not pending.`);
  if (item.kind !== kind)
    throw new EmpiricalRefusal(`Work item ${taskId} is not a ${kind} task.`);
  if (roastId && item.roastId !== roastId)
    throw new EmpiricalRefusal(`Work item ${taskId} belongs to another roast.`);
  if (experimentId && item.experimentId !== experimentId)
    throw new EmpiricalRefusal(
      `Work item ${taskId} belongs to another experiment.`,
    );
  return item;
};

const applyAxis = (
  current: PersistedRoastEmpiricalOutcome,
  update: OutcomeAxisUpdate,
): PersistedRoastEmpiricalOutcome => {
  switch (update.axis) {
    case "TECHNICAL":
      return { ...current, technical: structuredClone(update.value) };
    case "DESCRIPTIVE":
      return { ...current, descriptive: structuredClone(update.value) };
    case "PREFERENCE":
      return { ...current, preference: structuredClone(update.value) };
  }
};

export interface EmpiricalServiceOptions {
  now?: () => string;
  id?: (prefix: string) => string;
}

export const createEmpiricalService = (
  repository: EmpiricalRepository,
  options: EmpiricalServiceOptions = {},
) => {
  const now = options.now ?? (() => new Date().toISOString());
  const id = options.id ?? ((prefix: string) => `${prefix}-${crypto.randomUUID()}`);

  const createWorkItem = (input: {
    kind: DeferredWorkItemKind;
    actionableAt?: string | null;
    roastId?: string | null;
    lotId?: string | null;
    experimentId?: string | null;
    note?: string | null;
  }): DeferredWorkItem => {
    if (!input.roastId && !input.lotId && !input.experimentId)
      throw new EmpiricalRefusal("A work item must link a roast, lot, or experiment.");
    const item: DeferredWorkItem = {
      id: id("work"),
      kind: input.kind,
      status: "PENDING",
      createdAt: now(),
      actionableAt: input.actionableAt ?? null,
      completedAt: null,
      roastId: input.roastId ?? null,
      lotId: input.lotId ?? null,
      experimentId: input.experimentId ?? null,
      note: input.note ?? null,
    };
    repository.insertWorkItem(item);
    return structuredClone(item);
  };

  const completed = (item: DeferredWorkItem): DeferredWorkItem => ({
    ...item,
    status: "COMPLETED",
    completedAt: now(),
  });

  const recordColour = (
    taskId: string,
    input: Omit<RoastColourMeasurement, "id">,
  ): RoastColourMeasurement => {
    if (!Number.isFinite(input.value))
      throw new EmpiricalRefusal("Roast colour value must be finite.");
    if (input.scale.trim() === "")
      throw new EmpiricalRefusal("Roast colour must name its scale.");
    const item = requirePendingTask(
      repository,
      taskId,
      "MEASURE_ROAST_COLOUR",
      input.roastId,
    );
    const colour = { ...structuredClone(input), id: id("colour") };
    repository.insertColourAndCompleteWorkItem(colour, completed(item));
    return structuredClone(colour);
  };

  const saveOutcome = (
    roastId: string,
    update: OutcomeAxisUpdate,
    taskId?: string,
  ): PersistedRoastEmpiricalOutcome => {
    const next = applyAxis(requireRoast(repository, roastId), update);
    if (!taskId) repository.saveRoast(next);
    else {
      const kind = update.axis === "TECHNICAL" ? "CONTROLLED_COMPARISON" : "TASTE_ROAST";
      const item = requirePendingTask(repository, taskId, kind, roastId);
      repository.saveOutcomeAndCompleteWorkItem(next, completed(item));
    }
    return structuredClone(next);
  };

  const saveTaste = (
    roastId: string,
    input: {
      descriptive: DescriptiveSensoryResult;
      preference: SensoryPreferenceAssessment;
    },
    taskId: string,
  ): PersistedRoastEmpiricalOutcome => {
    const current = requireRoast(repository, roastId);
    const next: PersistedRoastEmpiricalOutcome = {
      ...current,
      descriptive: structuredClone(input.descriptive),
      preference: structuredClone(input.preference),
    };
    const item = requirePendingTask(repository, taskId, "TASTE_ROAST", roastId);
    repository.saveOutcomeAndCompleteWorkItem(next, completed(item));
    return structuredClone(next);
  };

  const setExecution = (
    roastId: string,
    execution: RoastExecutionValue,
  ): PersistedRoastEmpiricalOutcome => {
    const next = { ...requireRoast(repository, roastId), execution };
    repository.saveRoast(next);
    return structuredClone(next);
  };

  const setCorrections = (
    roastId: string,
    corrections: readonly RoastCorrection[],
  ): PersistedRoastEmpiricalOutcome => {
    const next = {
      ...requireRoast(repository, roastId),
      corrections: structuredClone(corrections),
    };
    repository.saveRoast(next);
    return structuredClone(next);
  };

  /**
   * Record that a human decided to test something.
   *
   * IT CHANGES NOTHING ELSE. No calibration, no MachineBatchProfile edit, no
   * MACHINE_DEFAULT promotion, no change to generic-v1 or to any rule a future
   * plan is resolved against, no approval and no reference promotion. Those
   * would all be the system drawing a conclusion from an experiment that has
   * not even run yet.
   *
   * The plan it is built around was resolved and accepted before this is
   * called, and is not an input: nothing here can re-resolve or alter it.
   */
  const createExperiment = (
    input: Pick<
      RoastExperiment,
      | "hypothesis"
      | "baselineRoastId"
      | "intendedChange"
      | "roastId"
      | "sourceClassification"
    >,
    conclusionTask?: { actionableAt?: string | null; note?: string | null } | null,
  ): RoastExperiment => {
    if (input.hypothesis.trim() === "")
      throw new EmpiricalRefusal("An experiment needs a hypothesis.");
    if (input.intendedChange.trim() === "")
      throw new EmpiricalRefusal("An experiment needs an intended change.");
    if (input.roastId !== null && input.roastId === input.baselineRoastId)
      throw new EmpiricalRefusal("An experiment cannot use its own roast as the baseline.");
    if (!repository.roast(input.baselineRoastId))
      throw new EmpiricalRefusal(`No empirical roast ${input.baselineRoastId}.`);
    if (input.roastId && !repository.roast(input.roastId))
      throw new EmpiricalRefusal(`No empirical roast ${input.roastId}.`);

    const experiment: RoastExperiment = {
      ...structuredClone(input),
      id: id("experiment"),
      status: "PENDING_CONCLUSION",
      conclusion: null,
      conclusionNote: null,
      createdAt: now(),
      concludedAt: null,
    };
    // Only when the caller asked for it. Defining an experiment does not
    // silently put a task on somebody's list.
    const task: DeferredWorkItem | null = conclusionTask
      ? {
          id: id("work"),
          kind: "CONCLUDE_EXPERIMENT",
          status: "PENDING",
          createdAt: now(),
          actionableAt: conclusionTask.actionableAt ?? null,
          completedAt: null,
          roastId: input.roastId,
          lotId: null,
          experimentId: experiment.id,
          note: conclusionTask.note ?? null,
        }
      : null;
    repository.insertExperiment(experiment, task);
    return structuredClone(experiment);
  };

  /**
   * What the experiment appeared to show.
   *
   * A conclusion is a FINDING, not an instruction. Recording one promotes no
   * reference, approves no roast, calibrates nothing and rewrites no rule — a
   * human reads it and decides what, if anything, to do.
   *
   * `taskId` is optional because an experiment concluded from the roast in
   * front of you is as legitimate as one prompted by a deferred task.
   */
  const concludeExperiment = (
    experimentId: string,
    conclusion: NonNullable<RoastExperiment["conclusion"]>,
    conclusionNote: string | null = null,
    taskId?: string,
  ): RoastExperiment => {
    const current = repository.experiment(experimentId);
    if (!current) throw new EmpiricalRefusal(`No experiment ${experimentId}.`);
    if (current.status !== "PENDING_CONCLUSION")
      throw new EmpiricalRefusal(`Experiment ${experimentId} is already concluded.`);
    const item = taskId
      ? requirePendingTask(
          repository,
          taskId,
          "CONCLUDE_EXPERIMENT",
          undefined,
          experimentId,
        )
      : null;
    const next: RoastExperiment = {
      ...current,
      status: "CONCLUDED",
      conclusion,
      conclusionNote,
      concludedAt: now(),
    };
    repository.concludeExperiment(next, item ? completed(item) : null);
    return structuredClone(next);
  };

  /**
   * Say what kind of record this roast is.
   *
   * DELIBERATE ONLY. Nothing else in this service reaches it: saving an outcome
   * axis, recording a colour, attaching an artifact and editing a roast all
   * leave the classification exactly as it was.
   *
   * And it says nothing about how any individual timestamp was captured.
   * "This roast really happened" does not make a LEGACY_UNVERIFIED event a live
   * capture — this function does not touch events at all, which is the only
   * way to keep the two claims from quietly merging.
   */
  const attestSource = (
    roastId: string,
    classification: SourceClassification,
    note: string | null = null,
    taskId?: string,
  ): { outcome: PersistedRoastEmpiricalOutcome; attestation: RoastSourceAttestation } => {
    const current = requireRoast(repository, roastId);
    if (current.sourceClassification === classification)
      throw new EmpiricalRefusal(
        `Roast ${roastId} is already recorded as ${classification}.`,
      );
    const attestation: RoastSourceAttestation = {
      id: id("attestation"),
      roastId,
      previousClassification: current.sourceClassification,
      newClassification: classification,
      changedAt: now(),
      note,
    };
    const item = taskId
      ? requirePendingTask(
          repository,
          taskId,
          "REVIEW_HISTORICAL_SOURCE_STATUS",
          roastId,
        )
      : null;
    repository.attestSource(attestation, item ? completed(item) : null);
    return {
      outcome: { ...structuredClone(current), sourceClassification: classification },
      attestation: structuredClone(attestation),
    };
  };

  /**
   * Save a controlled comparison of two roasts.
   *
   * It stores REFERENCES and a human's assessment. No measured value is copied
   * in, no winner is computed, no reference is promoted or replaced, no machine
   * default moves and no future plan changes.
   *
   * When a task started the comparison, completing that task is part of THIS
   * write, not a second request that can fail on its own.
   */
  const createComparison = (
    input: Omit<RoastComparison, "id" | "createdAt">,
    taskId?: string,
  ): RoastComparison => {
    if (input.roastAId === input.roastBId)
      throw new EmpiricalRefusal("A comparison needs two different roasts.");
    for (const roastId of [input.roastAId, input.roastBId])
      if (!repository.roast(roastId))
        throw new EmpiricalRefusal(`No empirical roast ${roastId}.`);
    if (!Number.isFinite(Date.parse(input.evaluatedAt)))
      throw new EmpiricalRefusal("A comparison needs a readable evaluation time.");

    const comparison: RoastComparison = {
      ...structuredClone(input),
      id: id("comparison"),
      createdAt: now(),
    };
    const item = taskId
      ? requirePendingTask(repository, taskId, "CONTROLLED_COMPARISON")
      : null;
    repository.insertComparison(comparison, item ? completed(item) : null);
    return structuredClone(comparison);
  };

  /**
   * Attach an artifact.
   *
   * The bytes are already stored by the time this runs — `storageKey` names
   * them. This records what the artifact IS, and records nothing about what it
   * depicts: no curve, no samples, no rate of rise, no detected first crack.
   */
  const attach = (
    input: Omit<RoastAttachment, "id">,
    taskId?: string,
  ): RoastAttachment => {
    if (input.byteSize < 0 || !Number.isInteger(input.byteSize))
      throw new EmpiricalRefusal("Attachment byte size must be a non-negative integer.");
    if (!repository.roast(input.roastId))
      throw new EmpiricalRefusal(`No empirical roast ${input.roastId}.`);
    const attachment = { ...structuredClone(input), id: id("attachment") };
    const item = taskId
      ? requirePendingTask(
          repository,
          taskId,
          "ATTACH_CURVE_SCREENSHOT",
          input.roastId,
        )
      : null;
    repository.insertAttachment(attachment, item ? completed(item) : null);
    return structuredClone(attachment);
  };

  return {
    createWorkItem,
    recordColour,
    saveOutcome,
    saveTaste,
    setExecution,
    setCorrections,
    createExperiment,
    concludeExperiment,
    attestSource,
    createComparison,
    attach,
  };
};
