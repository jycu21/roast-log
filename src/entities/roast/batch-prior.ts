import type {
  BiasValue,
  MachineBatchProfile,
  ProfileControlSequence,
  SequencePatch,
} from "./batch-profile";
import type { ChargeTarget, Machine } from "./machine";
import type { Sourced } from "./number-source";
import type { Range, StepTrigger } from "./step-trigger";
import {
  M10_BATCH_PRIOR_REASON_IDS,
  type BatchPriorAuthoredReason,
  type BatchPriorMaterialization,
} from "./batch-prior-metadata";

export * from "./batch-prior-metadata";

export const M10_BATCH_PRIOR_MODEL_ID = "m10-batch-prior-v1" as const;

/** The only inputs the M10 prior is allowed to observe. */
export interface M10BatchPriorInput {
  machine: Machine;
  profile: {
    machineBatchProfileId: string;
    profileRevision: number;
    nominalBatchSizeG: number;
  };
}

/**
 * Machine/load state only. Development and delta BT are deliberately absent:
 * they belong to roast-target policy, not the machine prior.
 */
export interface MachineBatchPriorState {
  charge: Record<BiasValue, Sourced<ChargeTarget>>;
  baseSequence: ProfileControlSequence;
  earlyEnergy: Record<BiasValue, SequencePatch>;
  dryingSeconds: Sourced<Range>;
  maillardSeconds: Sourced<Range>;
  turningPointSeconds: Sourced<number>;
  turningPointTempC: Sourced<number>;
  dryEndTempC: Sourced<number>;
  firstCrackTempC: Sourced<number>;
}

export interface BatchPriorProposal {
  state: MachineBatchPriorState;
  materialization: BatchPriorMaterialization;
}

const ALLOWED_INPUT_KEYS = new Set(["machine", "profile"]);
const ALLOWED_PROFILE_KEYS = new Set([
  "machineBatchProfileId",
  "profileRevision",
  "nominalBatchSizeG",
]);

/** Runtime closure complements TypeScript's excess-property check. */
const assertClosedInput = (input: M10BatchPriorInput): void => {
  for (const key of Object.keys(input))
    if (!ALLOWED_INPUT_KEYS.has(key))
      throw new Error(`m10 batch prior does not accept coffee or planning input "${key}"`);
  for (const key of Object.keys(input.profile))
    if (!ALLOWED_PROFILE_KEYS.has(key))
      throw new Error(`m10 batch prior profile input does not accept "${key}"`);
};

const triggerSources = (trigger: StepTrigger): string[] => {
  switch (trigger.kind) {
    case "TIME": return [trigger.atSeconds.source];
    case "TIME_WINDOW": return [trigger.seconds.source];
    case "SENSOR_VALUE": return [trigger.value.source];
    case "SENSOR_WINDOW": return [trigger.range.source];
    case "ROAST_EVENT": return trigger.afterSeconds ? [trigger.afterSeconds.source] : [];
    case "PHASE_FRACTION": return [trigger.fraction.source];
    case "MANUAL_CUE": return [];
  }
};

/** A generated prior cannot smuggle in a stronger evidence label. */
export const assertStartingGuessPrior = (state: MachineBatchPriorState): void => {
  const sources = [
    ...Object.values(state.charge).map((v) => v.source),
    ...state.baseSequence.flatMap((step) => [
      ...triggerSources(step.trigger),
      ...step.setpoints.map((setpoint) => setpoint.value.source),
    ]),
    ...Object.values(state.earlyEnergy).flatMap((patch) => [
      ...patch.triggerOverrides.flatMap((override) => triggerSources(override.trigger)),
      ...patch.setpointOverrides.map((override) => override.value.source),
    ]),
    state.dryingSeconds.source,
    state.maillardSeconds.source,
    state.turningPointSeconds.source,
    state.turningPointTempC.source,
    state.dryEndTempC.source,
    state.firstCrackTempC.source,
  ];
  if (sources.some((source) => source !== "STARTING_GUESS"))
    throw new Error("every numeric leaf produced by a batch prior must be STARTING_GUESS");

  // Turning point is something the roaster observes and records. It is not a
  // clock command, even when the prior carries an expected time for diagnosis.
  const turningPointStep = state.baseSequence.find((step) => step.stepId === "s4");
  if (turningPointStep?.trigger.kind !== "ROAST_EVENT" ||
      turningPointStep.trigger.event !== "TURNING_POINT")
    throw new Error("the M10 turning-point step must remain an observed roast event, not a command trigger");
};

const assertAuthorship = (reasons: readonly BatchPriorAuthoredReason[]): void => {
  if (reasons.length === 0)
    throw new Error("a materialized batch prior must record its authored reasons");
  for (const reason of reasons) {
    if (!M10_BATCH_PRIOR_REASON_IDS.includes(reason.reasonId))
      throw new Error(`unknown M10 batch-prior reason "${reason.reasonId}"`);
    if (reason.source !== "STARTING_GUESS")
      throw new Error("batch-prior authorship cannot claim a source stronger than STARTING_GUESS");
    if (reason.targets.length === 0)
      throw new Error(`batch-prior reason "${reason.reasonId}" must name its authored targets`);
    if (reason.inputFields[0] !== "machine" || reason.inputFields[1] !== "nominalBatchSizeG")
      throw new Error("batch-prior authorship inputs must be machine and nominalBatchSizeG only");
  }
};

/**
 * Materialization shell only. The injected author is where a separately
 * approved numeric template will eventually live; this module contains none.
 */
export const materializeM10BatchPrior = (
  input: M10BatchPriorInput,
  author: (input: M10BatchPriorInput) => {
    state: MachineBatchPriorState;
    modelVersion: string;
    reasons: readonly BatchPriorAuthoredReason[];
    materializedAt: string;
  },
): BatchPriorProposal => {
  assertClosedInput(input);
  const authored = author(structuredClone(input));
  assertStartingGuessPrior(authored.state);
  assertAuthorship(authored.reasons);
  return structuredClone({
    state: authored.state,
    materialization: {
      model: { id: M10_BATCH_PRIOR_MODEL_ID, version: authored.modelVersion },
      machineId: input.machine.id ?? input.machine.name,
      machineBatchProfileId: input.profile.machineBatchProfileId,
      profileRevisionAtMaterialization: input.profile.profileRevision,
      nominalBatchSizeG: input.profile.nominalBatchSizeG,
      materializedAt: authored.materializedAt,
      reasons: authored.reasons,
    },
  });
};

export interface BatchPriorUsage {
  roastCount: number;
  calibratedLeafCount: number;
}

export type BatchPriorAdoptionReview =
  | { status: "AVAILABLE_FULL_REPLACEMENT"; reason: string }
  | { status: "KEEP_CURRENT"; reason: string }
  | { status: "MANUAL_MIGRATION_REQUIRED"; reason: string };

export const reviewBatchPriorAdoption = (
  profile: MachineBatchProfile,
  proposal: BatchPriorProposal,
  usage: BatchPriorUsage,
): BatchPriorAdoptionReview => {
  if (proposal.materialization.machineBatchProfileId !== profile.id ||
      proposal.materialization.nominalBatchSizeG !== profile.nominalBatchSizeG)
    return { status: "KEEP_CURRENT", reason: "The proposal is for a different profile identity or nominal size." };
  if (profile.batchPrior?.materialization.model.id === proposal.materialization.model.id &&
      profile.batchPrior.materialization.model.version === proposal.materialization.model.version)
    return { status: "KEEP_CURRENT", reason: "This profile already uses that prior version." };
  if (usage.roastCount > 0 || usage.calibratedLeafCount > 0)
    return {
      status: "MANUAL_MIGRATION_REQUIRED",
      reason: "This profile has roast usage or calibrated leaves and cannot be rebased automatically.",
    };
  return {
    status: "AVAILABLE_FULL_REPLACEMENT",
    reason: "The generated prior is pristine and may be replaced whole after explicit review.",
  };
};

export const adoptBatchPrior = (
  profile: MachineBatchProfile,
  proposal: BatchPriorProposal,
  usage: BatchPriorUsage,
  adoptedAt: string,
): MachineBatchProfile => {
  const review = reviewBatchPriorAdoption(profile, proposal, usage);
  if (review.status !== "AVAILABLE_FULL_REPLACEMENT") throw new Error(review.reason);
  assertStartingGuessPrior(proposal.state);
  const previous = profile.batchPrior?.materialization.model ?? { id: "legacy-unversioned", version: "0" };
  return structuredClone({
    ...profile,
    ...proposal.state,
    revision: profile.revision + 1,
    batchPrior: {
      materialization: proposal.materialization,
      adoptionHistory: [
        ...(profile.batchPrior?.adoptionHistory ?? []),
        {
          from: previous,
          to: proposal.materialization.model,
          nominalBatchSizeG: profile.nominalBatchSizeG,
          adoptedAt,
          kind: "FULL_REPLACEMENT" as const,
        },
      ],
    },
  });
};
