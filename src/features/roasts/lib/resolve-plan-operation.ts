import { classifyProcess } from "../../../entities/green-lot/process-classification";
import type { MachineBatchProfile } from "../../../entities/roast/batch-profile";
import { applyCorrections, type RoastCorrection } from "../../../entities/roast/control-sequence";
import {
  CUP_GOAL_OFFSETS,
  type CupGoalValue,
} from "../../../entities/roast/cup-goal";
import {
  GENERIC_V1,
  type FirstRoastDecision,
  type GreenCoffeeFeatures,
} from "../../../entities/roast/generic-v1";
import {
  effectiveHeuristicId,
  type Machine,
} from "../../../entities/roast/machine";
import type { ResolvedPlan } from "../../../entities/roast/resolve-plan";
import type { TechnicalRoastAssessment } from "../../../entities/roast/technical-assessment";
import type { EvidenceEligibility } from "../../../entities/roast/evidence-eligibility";
import {
  correctFromHistory,
  type HistoryCorrection,
  type VotingHeuristic,
} from "./history-correction";
import {
  selectFirstRoast,
  type AcceptedChange,
  type SameLotRoast,
  type Selection,
} from "./first-roast-selection";
import { sameProfile } from "./observed-evidence";
import {
  relevantCoffees,
  type ShortlistCandidate,
  type ShortlistEntry,
} from "./shortlist";

/** A policy that can make the initial decision and govern its own history vote. */
export interface PlanningHeuristic extends VotingHeuristic {
  choose: (green: GreenCoffeeFeatures) => FirstRoastDecision;
}

export const FIRST_ROAST_HEURISTICS: Readonly<Record<string, PlanningHeuristic>> = {
  [GENERIC_V1.id]: GENERIC_V1,
};

export interface PlanningLotRecord {
  id: string;
  name: string;
  process: string | null;
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
  /** Numeric measurements recorded but not yet read by the selected policy. */
  extraFeatures?: readonly { key: string; value: number }[];
}

export interface HistoricalDecisionSnapshot {
  batchPrior?: MachineBatchProfile["batchPrior"];
  heuristicId: string | null;
  heuristicVersion: string | null;
  machineBatchProfileId: string | null;
  profileRevision: number | null;
  cupGoal: string;
  finalChargeBias: "GENTLER" | "STANDARD" | "STRONGER" | null;
  finalEarlyEnergyBias: "GENTLER" | "STANDARD" | "STRONGER" | null;
}

export interface HistoricalPlanSnapshot {
  decision: HistoricalDecisionSnapshot;
  resolvedPlan: ResolvedPlan;
}

export interface PlanningRoastRecord {
  id: string;
  batch: string;
  roastDate: string;
  greenLotId: string;
  machineBatchProfileId: string | null;
  cuppingVerdict: string;
  isReference: boolean;
  reachedDrop: boolean;
  /** null means nobody recorded whether the planned sequence was followed. */
  corrections: readonly RoastCorrection[] | null;
  advisorState: string | null;
  acceptedChange: AcceptedChange | null;
  /** Immutable by-value snapshot. Never rebuilt from today's profile. */
  planSnapshot: HistoricalPlanSnapshot | null;
  technicalAssessment?: TechnicalRoastAssessment | null;
}

/** Authoritative state loaders. The HTTP handler supplies an adapter only. */
export interface PlanningRepository {
  profileById: (id: string) => MachineBatchProfile | null;
  machineForProfile: (profile: MachineBatchProfile) => Machine | null;
  lotById: (id: string) => PlanningLotRecord | null;
  lots: () => readonly PlanningLotRecord[];
  roasts: () => readonly PlanningRoastRecord[];
}

export type ResolvePlanAction =
  | { kind: "BUILD_ON_ROAST"; roastId: string }
  | { kind: "START_FRESH_FROM_PROFILE" };

export interface ResolvePlanRequest {
  machineBatchProfileId: string;
  greenLotId: string;
  cupGoal: CupGoalValue;
  action?: ResolvePlanAction;
}

export class PlanningNotFoundError extends Error {}
export class InvalidPlanningActionError extends Error {}

export interface RelevantLotSnapshot extends ShortlistEntry {
  displayedBatch: string | null;
  chargeVoteBlockedBecause: string | null;
  earlyEnergyVoteBlockedBecause: string | null;
}

export interface ResolvePlanOperationResult {
  status: "RESOLVED" | "NEEDS_USER_CHOICE" | "PLANNING_UNAVAILABLE";
  machineBatchProfileId: string;
  profileRevision: number;
  cupGoal: CupGoalValue;
  basis: Selection["basis"];
  machineSnapshot: ResolvedPlan["machineSnapshot"];
  decision: Selection["record"];
  relevantLots: readonly RelevantLotSnapshot[];
  historyVotes: {
    charge: HistoryCorrection["chargeVotes"];
    earlyEnergy: HistoryCorrection["earlyEnergyVotes"];
  };
  historyCorrection: HistoryCorrection | null;
  sameLotHistory: readonly {
    roastId: string;
    batch: string;
    machineBatchProfileId: string | null;
    cuppingVerdict: string;
    isReference: boolean;
    usable: boolean;
    unusableBecause: string | null;
    technicalEligibility: EvidenceEligibility;
  }[];
  choices: readonly { roastId: string; batch: string }[] | null;
  actions: Selection["actions"];
  appliedChange: AcceptedChange | null;
  sameLotPlanBasis: {
    kind: Selection["basis"]["kind"];
    sourceRoastId: string;
    sourceBatch: string;
    sourceProfileRevision: number;
    sourceCupGoal: string;
  } | null;
  resolvedPlan: ResolvedPlan | null;
  planningUnavailableBecause: string | null;
}

const greenFeatures = (lot: PlanningLotRecord): GreenCoffeeFeatures => ({
  densityGramsPerLitre: lot.densityGramsPerLitre,
  moisturePct: lot.moisturePct,
  ...classifyProcess(lot.process ?? ""),
  extra: lot.extraFeatures ?? [],
});

const materialiseSameLot = (roast: PlanningRoastRecord): SameLotRoast => {
  const stored = roast.planSnapshot?.resolvedPlan ?? null;
  let materializationError: string | null = null;
  let executedSequence = stored?.resolvedSequence ?? [];

  if (!stored) {
    materializationError =
      "This roast has no stored resolved plan, so there is no executable sequence to copy.";
  } else if (
    roast.planSnapshot?.decision.machineBatchProfileId !==
    roast.machineBatchProfileId
  ) {
    materializationError =
      "The stored decision names a different batch profile, so this plan cannot be copied.";
  } else if (roast.corrections != null) {
    const materialised = applyCorrections(stored.resolvedSequence, roast.corrections);
    executedSequence = materialised.sequence;
    if (materialised.needsConfirmation.length > 0)
      materializationError = materialised.needsConfirmation[0]!.reason;
  }

  return {
    id: roast.id,
    batch: roast.batch,
    machineBatchProfileId: roast.machineBatchProfileId,
    cuppingVerdict: roast.cuppingVerdict,
    isReference: roast.isReference,
    reachedDrop: roast.reachedDrop,
    corrections: roast.corrections,
    advisorState: roast.advisorState,
    acceptedChange: roast.acceptedChange,
    resolvedPlan: stored,
    executedSequence,
    materializationError,
    technicalAssessment: roast.technicalAssessment ?? null,
  };
};

const shortlistCandidates = (
  lots: readonly PlanningLotRecord[],
  roasts: readonly PlanningRoastRecord[],
  targetLotId: string,
  profileId: string,
): ShortlistCandidate[] => {
  const onProfile = roasts.filter((roast) =>
    sameProfile({ machineBatchProfileId: profileId }, roast),
  );

  return lots.flatMap((lot) => {
    if (lot.id === targetLotId) return [];
    const history = onProfile.filter((roast) => roast.greenLotId === lot.id);
    if (history.length === 0) return [];
    const process = classifyProcess(lot.process ?? "");
    return [{
      lotId: lot.id,
      name: lot.name,
      densityGramsPerLitre: lot.densityGramsPerLitre,
      moisturePct: lot.moisturePct,
      baseProcess: process.baseProcess,
      processingTraits: process.processingTraits,
      isReference: history.some((roast) => roast.isReference),
      approved: history.some((roast) => roast.cuppingVerdict === "APPROVED"),
      lastRoastDate: history.map((roast) => roast.roastDate).sort().at(-1)!,
    }];
  });
};

const statusOf = (selection: Selection): ResolvePlanOperationResult["status"] =>
  selection.basis.kind === "NO_HEURISTIC_CONFIGURED"
    ? "PLANNING_UNAVAILABLE"
    : selection.resolved == null
      ? "NEEDS_USER_CHOICE"
      : "RESOLVED";

const isCompleteResolvedPlan = (
  resolved: Selection["resolved"],
): resolved is ResolvedPlan => resolved != null && "resolvedTargets" in resolved;

/**
 * The single first/same-lot planning operation.
 *
 * It loads identities, then composes the existing policy, shortlist, history
 * correction, same-lot selector and resolver. It contains no roasting table,
 * threshold, vote rule or machine number of its own.
 */
export const resolvePlanOperation = (input: {
  request: ResolvePlanRequest;
  repository: PlanningRepository;
  heuristics?: Readonly<Record<string, PlanningHeuristic>>;
}): ResolvePlanOperationResult => {
  const { request, repository } = input;
  const profile = repository.profileById(request.machineBatchProfileId);
  if (!profile)
    throw new PlanningNotFoundError(`No batch profile ${request.machineBatchProfileId}.`);

  const machine = repository.machineForProfile(profile);
  if (!machine)
    throw new PlanningNotFoundError(`No machine owns batch profile ${profile.id}.`);

  const lot = repository.lotById(request.greenLotId);
  if (!lot) throw new PlanningNotFoundError(`No green lot ${request.greenLotId}.`);

  const allRoasts = repository.roasts();
  const sameLotRecords = allRoasts.filter((roast) => roast.greenLotId === lot.id);
  const requestedRoastId =
    request.action?.kind === "BUILD_ON_ROAST" ? request.action.roastId : null;
  if (requestedRoastId != null &&
      !sameLotRecords.some((roast) => roast.id === requestedRoastId))
    throw new InvalidPlanningActionError(
      `Roast ${requestedRoastId} is not history for green lot ${lot.id}.`,
    );

  const heuristicId = effectiveHeuristicId(machine, profile);
  const heuristics = input.heuristics ?? FIRST_ROAST_HEURISTICS;
  const heuristic = heuristicId == null ? null : heuristics[heuristicId] ?? null;
  const green = greenFeatures(lot);

  const planning = {
    relevant: [] as ShortlistEntry[],
    correction: null as HistoryCorrection | null,
  };

  const selection = selectFirstRoast({
    machine,
    profile,
    heuristic,
    green,
    cupGoal: request.cupGoal,
    cupGoalOffsets: CUP_GOAL_OFFSETS[request.cupGoal],
    sameLot: sameLotRecords.map(materialiseSameLot),
    shortlist: [],
    explicitAction: request.action,
    correctDecision: heuristic
      ? (decision) => {
          const candidates = shortlistCandidates(
            repository.lots(),
            allRoasts,
            lot.id,
            profile.id,
          );
          planning.relevant = relevantCoffees({ target: green, candidates, heuristic });
          const byLot = new Map(planning.relevant.map((entry) => [entry.lotId, entry]));
          planning.correction = correctFromHistory({
            target: green,
            green: {
              chargeBias: decision.chargeBias,
              earlyEnergyBias: decision.earlyEnergyBias,
            },
            relevant: allRoasts.flatMap((roast) => {
              const entry = byLot.get(roast.greenLotId);
              if (!entry || !sameProfile({ machineBatchProfileId: profile.id }, roast)) return [];
              const candidateLot = repository.lotById(roast.greenLotId);
              if (!candidateLot) return [];
              const storedDecision = roast.planSnapshot?.decision;
              const withinStoredBoundary =
                storedDecision?.machineBatchProfileId === profile.id;
              return [{
                lotId: roast.greenLotId,
                roastId: roast.id,
                batch: roast.batch,
                densityGramsPerLitre: candidateLot.densityGramsPerLitre,
                moisturePct: candidateLot.moisturePct,
                reasons: entry.reasons,
                isReference: roast.isReference,
                cuppingVerdict: roast.cuppingVerdict,
                finalChargeBias: withinStoredBoundary
                  ? storedDecision.finalChargeBias
                  : null,
                finalEarlyEnergyBias:
                  withinStoredBoundary
                    ? storedDecision.finalEarlyEnergyBias
                    : null,
                technicalAssessment: roast.technicalAssessment,
              }];
            }),
            heuristic,
          });
          return planning.correction;
        }
      : undefined,
  });

  if (requestedRoastId != null &&
      selection.basis.kind !== "COPIED_FROM_USER_CHOICE")
    throw new InvalidPlanningActionError(
      `Roast ${requestedRoastId} cannot be used as a plan basis.`,
    );

  const complete = isCompleteResolvedPlan(selection.resolved)
    ? selection.resolved
    : null;
  const sourceId = "sourceRoastId" in selection.basis
    ? selection.basis.sourceRoastId
    : null;
  const source = sourceId == null
    ? null
    : sameLotRecords.find((roast) => roast.id === sourceId) ?? null;
  const displayed = new Map(
    (planning.correction?.displayed ?? []).map((entry) => [entry.lotId, entry]),
  );

  // A decision becomes history at this boundary. Clone every nested value so
  // later profile calibration, machine edits or reference changes cannot alter
  // the response a caller persists.
  return structuredClone({
    status: statusOf(selection),
    machineBatchProfileId: profile.id,
    profileRevision: complete?.profileRevision ?? profile.revision,
    cupGoal: request.cupGoal,
    basis: selection.basis,
    machineSnapshot: complete?.machineSnapshot ?? {
      name: machine.name,
      controlChannels: machine.controlChannels,
      sensors: machine.sensors,
    },
    decision: selection.record,
    relevantLots: planning.relevant.map((entry) => {
      const shown = displayed.get(entry.lotId);
      return {
        ...entry,
        displayedBatch: shown?.batch ?? null,
        chargeVoteBlockedBecause: shown?.chargeVoteBlockedBecause ?? null,
        earlyEnergyVoteBlockedBecause: shown?.earlyEnergyVoteBlockedBecause ?? null,
      };
    }),
    historyVotes: {
      charge: planning.correction?.chargeVotes ?? [],
      earlyEnergy: planning.correction?.earlyEnergyVotes ?? [],
    },
    historyCorrection: planning.correction,
    sameLotHistory: selection.history.map((entry) => ({
      roastId: entry.id,
      batch: entry.batch,
      machineBatchProfileId: entry.machineBatchProfileId,
      cuppingVerdict: entry.cuppingVerdict,
      isReference: entry.isReference,
      usable: entry.usable,
      unusableBecause: entry.unusableBecause,
      technicalEligibility: entry.technicalEligibility,
    })),
    choices: selection.choices?.map((entry) => ({
      roastId: entry.id,
      batch: entry.batch,
    })) ?? null,
    actions: selection.actions,
    appliedChange: selection.appliedChange,
    sameLotPlanBasis: source?.planSnapshot
      ? {
          kind: selection.basis.kind,
          sourceRoastId: source.id,
          sourceBatch: source.batch,
          sourceProfileRevision: source.planSnapshot.resolvedPlan.profileRevision,
          sourceCupGoal: source.planSnapshot.decision.cupGoal,
        }
      : null,
    resolvedPlan: complete,
    planningUnavailableBecause:
      selection.basis.kind === "NO_HEURISTIC_CONFIGURED"
        ? heuristicId == null
          ? "This machine and profile have no first-roast heuristic configured."
          : `The configured first-roast heuristic ${heuristicId} is not available.`
        : null,
  } satisfies ResolvePlanOperationResult);
};
