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
import type {
  BorrowedStartingPoint,
  ResolvedPlan,
} from "../../../entities/roast/resolve-plan";
import type { TechnicalRoastAssessment } from "../../../entities/roast/technical-assessment";
import {
  technicalEligibilityFor,
  type EvidenceEligibility,
} from "../../../entities/roast/evidence-eligibility";
import type { SourceClassification } from "../../../entities/roast/source-classification";
import {
  sequenceBasisOf,
  startingPointCandidates,
  startingPointEligibility,
  startingPointHistory,
  processLabel,
  type SequenceBasis,
  type StartingPointCandidate,
  type StartingPointHistory,
  type StartingPointRoast,
} from "./starting-points";
import {
  correctFromHistory,
  type HistoryCorrection,
  type VotingHeuristic,
} from "./history-correction";
import {
  selectFirstRoast,
  type AcceptedChange,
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
  /**
   * What kind of record this is. Absent means the caller could not say, and an
   * unstated classification is treated as UNVERIFIED_HISTORICAL rather than as
   * a real artifact — the safe reading, since the whole point of the field is
   * to keep fixtures and imports out of numeric evidence.
   */
  sourceClassification?: SourceClassification;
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
  /**
   * "Use this previous roast as my starting hypothesis."
   *
   * It carries an ID, not a roast. The client asks; the server decides, and
   * re-checks every rule below before a single number is borrowed.
   */
  | { kind: "USE_STARTING_POINT"; roastId: string }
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
    sequenceBasis: SequenceBasis;
  } | null;
  startingPoint: StartingPointState | null;
  resolvedPlan: ResolvedPlan | null;
  planningUnavailableBecause: string | null;
}

/**
 * The immutable record of a borrowed starting point.
 *
 * EVERY DISPLAY FACT IS SNAPSHOTTED BY VALUE. Renaming the source lot, editing
 * its process, recalibrating its profile or withdrawing its approval must not
 * change what this plan says it was built on — the whole reason to store it is
 * to be able to answer, months later, what the operator was actually looking at
 * when they chose.
 *
 * There is no similarity field, no equivalence field and no process-family
 * field, because no such fact was ever established. The only claim this makes
 * is `chosenManually: true`.
 */
export interface ManualStartingPointSnapshot {
  sourceRoastId: string;
  sourceBatch: string;
  sourceRoastDate: string;
  sourceLotId: string;
  sourceLotName: string;
  /** The source lot's exact process label as it read at this moment. */
  sourceProcess: string | null;
  sourceMachineBatchProfileId: string;
  sourceProfileRevision: number;
  sourceCupGoal: string | null;
  sourceClassification: SourceClassification;
  /** Whether the borrowed numbers are what was executed, or only what was planned. */
  borrowedSequenceBasis: SequenceBasis;
  sourceTechnicalEligibility: EvidenceEligibility;
  /** Always true. Present so the stored record states it rather than implying it. */
  chosenManually: true;
}

export interface StartingPointState {
  /**
   * Whether the UI may offer "Choose previous roast" at all. False whenever
   * this lot's own history on this profile is answering the question — the
   * automatic branches are stronger evidence and must not be talked over.
   */
  offerable: boolean;
  history: StartingPointHistory;
  chosen: ManualStartingPointSnapshot | null;
}

const greenFeatures = (lot: PlanningLotRecord): GreenCoffeeFeatures => ({
  densityGramsPerLitre: lot.densityGramsPerLitre,
  moisturePct: lot.moisturePct,
  ...classifyProcess(lot.process ?? ""),
  extra: lot.extraFeatures ?? [],
});

/**
 * A stored roast turned into something copyable: the plan it started from, plus
 * whatever was corrected while it ran.
 *
 * The same function serves the same-lot branch and the manual starting point,
 * because "can this roast be turned into an executable sequence" is one
 * question with one answer. Splitting it would let a roast be uncopyable as
 * same-lot history and borrowable as an analogy at the same moment.
 */
const materialiseForCopy = (roast: PlanningRoastRecord): StartingPointRoast => {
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
    roastDate: roast.roastDate,
    greenLotId: roast.greenLotId,
    cupGoal: roast.planSnapshot?.decision.cupGoal ?? null,
    // Unstated is treated as unverified, never as real. The conservative
    // reading is the only safe default for a flag whose job is exclusion.
    sourceClassification: roast.sourceClassification ?? "UNVERIFIED_HISTORICAL",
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
 * Whether a borrowed starting point may be offered, and what the app can
 * honestly say about why.
 *
 * OFFERABLE IS NARROW ON PURPOSE. It is true only on the cold-start path — the
 * one where the planner was going to answer from the batch profile and the
 * green rule because this coffee has nothing of its own to say on this profile.
 * Every other branch is real same-lot evidence, and offering to borrow another
 * coffee's roast beside it would invite the operator to overrule the better
 * answer with a worse one.
 */
const startingPointStateFor = (input: {
  selection: Selection;
  lot: PlanningLotRecord;
  profileId: string;
  roasts: readonly PlanningRoastRecord[];
  lotById: (id: string) => PlanningLotRecord | null;
  manual: { roast: StartingPointRoast; borrowed: BorrowedStartingPoint } | null;
}): StartingPointState | null => {
  const { selection, lot, profileId, roasts, lotById, manual } = input;
  const kind = selection.basis.kind;
  if (kind === "NO_HEURISTIC_CONFIGURED") return null;

  const history = startingPointHistory({
    target: lot,
    planningProfileId: profileId,
    roasts,
    lotById,
  });

  if (manual == null)
    return {
      offerable: kind === "GREEN_RULE_ONLY" || kind === "GREEN_RULE_WITH_HISTORY",
      history,
      chosen: null,
    };

  const sourceLot = lotById(manual.roast.greenLotId);
  const stored = manual.roast.resolvedPlan!;
  return {
    offerable: true,
    history,
    chosen: {
      sourceRoastId: manual.roast.id,
      sourceBatch: manual.roast.batch,
      sourceRoastDate: manual.roast.roastDate,
      sourceLotId: manual.roast.greenLotId,
      // Snapshotted, not looked up later. A renamed lot must not silently
      // rewrite what a historical plan says it borrowed from.
      sourceLotName: sourceLot?.name ?? manual.roast.greenLotId,
      sourceProcess: processLabel(sourceLot?.process ?? null),
      sourceMachineBatchProfileId: manual.roast.machineBatchProfileId!,
      sourceProfileRevision: stored.profileRevision,
      sourceCupGoal: manual.roast.cupGoal,
      sourceClassification: manual.roast.sourceClassification,
      borrowedSequenceBasis: sequenceBasisOf(manual.roast.technicalAssessment),
      sourceTechnicalEligibility: technicalEligibilityFor(
        "SAME_LOT_COPY",
        manual.roast.technicalAssessment ?? null,
      ),
      chosenManually: true,
    },
  };
};

/**
 * The candidates an operator may choose between, and the facts about this
 * coffee that make the offer meaningful.
 *
 * A READ, deliberately separate from resolving a plan. The list is current
 * state that changes as roasts are logged and cupped; the accepted plan is an
 * immutable record. Freezing a candidate list into every plan snapshot would
 * store a menu nobody chose from as though it were part of the decision.
 */
export const startingPointsOperation = (input: {
  request: { machineBatchProfileId: string; greenLotId: string };
  repository: PlanningRepository;
}): {
  machineBatchProfileId: string;
  greenLotId: string;
  history: StartingPointHistory;
  candidates: readonly StartingPointCandidate[];
} => {
  const { request, repository } = input;
  const profile = repository.profileById(request.machineBatchProfileId);
  if (!profile)
    throw new PlanningNotFoundError(`No batch profile ${request.machineBatchProfileId}.`);
  const lot = repository.lotById(request.greenLotId);
  if (!lot) throw new PlanningNotFoundError(`No green lot ${request.greenLotId}.`);

  const roasts = repository.roasts();
  return structuredClone({
    machineBatchProfileId: profile.id,
    greenLotId: lot.id,
    history: startingPointHistory({
      target: lot,
      planningProfileId: profile.id,
      roasts,
      lotById: repository.lotById,
    }),
    candidates: startingPointCandidates({
      target: lot,
      planningProfileId: profile.id,
      roasts: roasts.map(materialiseForCopy),
      lotById: repository.lotById,
    }),
  });
};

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

  /**
   * THE MANUAL CHOICE, VALIDATED HERE AND NOWHERE ELSE FIRST.
   *
   * The request carries an id. Everything the plan will be built from is loaded
   * from the store, and every rule is re-checked against it. A client that
   * posted a whole roast, or a client that posted the id of a 600 g roast onto
   * a 1000 g plan, gets a refusal — the profile boundary has no "but the
   * operator chose it" exception, and this is the line where saying so matters.
   */
  const manualRoastId =
    request.action?.kind === "USE_STARTING_POINT" ? request.action.roastId : null;
  let manual: { roast: StartingPointRoast; borrowed: BorrowedStartingPoint } | null = null;
  if (manualRoastId != null) {
    const record = allRoasts.find((roast) => roast.id === manualRoastId);
    if (!record)
      throw new InvalidPlanningActionError(`No roast ${manualRoastId}.`);
    if (record.greenLotId === lot.id)
      throw new InvalidPlanningActionError(
        `Roast ${manualRoastId} is history for this green lot — build on it directly instead of borrowing it.`,
      );

    const materialised = materialiseForCopy(record);
    const eligibility = startingPointEligibility(materialised, profile.id);
    if (!eligibility.selectable)
      throw new InvalidPlanningActionError(
        `Roast ${manualRoastId} cannot be used as a starting point. ${eligibility.notSelectableBecause ?? ""}`.trim(),
      );

    const stored = materialised.resolvedPlan;
    // Unreachable given the eligibility above, which fails without a stored
    // plan. Stated anyway, because the alternative is a borrowed sequence with
    // no charge and no labels.
    if (!stored)
      throw new InvalidPlanningActionError(
        `Roast ${manualRoastId} has no stored resolved plan to borrow.`,
      );

    manual = {
      roast: materialised,
      borrowed: {
        // The EXECUTED sequence where corrections were recorded; the accepted
        // plan otherwise. Which of the two it is, is stated in the snapshot
        // below rather than left for the reader to assume.
        sequence: materialised.executedSequence,
        charge: stored.resolvedCharge,
        chargeSource: stored.resolvedChargeSource,
        sources: stored.resolvedSources,
      },
    };
  }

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
    sameLot: sameLotRecords.map(materialiseForCopy),
    shortlist: [],
    explicitAction: request.action,
    ...(manual
      ? {
          startingPoint: {
            ...manual.borrowed,
            sourceRoastId: manual.roast.id,
          },
        }
      : {}),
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

  /**
   * A borrowed guess is a COLD-START hypothesis and nothing else.
   *
   * If the selector did not reach the manual branch, this lot now has its own
   * history on this profile and that history is the answer. Refusing is louder
   * than silently ignoring the request, and it is what makes the borrowed
   * context disappear the moment real same-lot evidence exists — rather than
   * lingering as a preference nobody can see.
   */
  if (manualRoastId != null && selection.basis.kind !== "MANUAL_STARTING_POINT")
    throw new InvalidPlanningActionError(
      `Roast ${manualRoastId} is no longer usable as a starting point: ` +
        `this coffee now has its own history on this batch profile.`,
    );

  const complete = isCompleteResolvedPlan(selection.resolved)
    ? selection.resolved
    : null;
  /**
   * The SAME-LOT source, and only the same-lot source.
   *
   * `MANUAL_STARTING_POINT` also carries a `sourceRoastId`, and it must never
   * reach `sameLotPlanBasis` below — that field is what the UI turns into
   * "Copied from Roast 14" and "Based on Roast 14", both of which are claims
   * about THIS lot's own history. Excluding it by name rather than relying on
   * the borrowed roast being absent from `sameLotRecords`: that happens to be
   * true today, and it is the wrong thing for this guarantee to rest on.
   */
  const sourceId =
    selection.basis.kind !== "MANUAL_STARTING_POINT" &&
    "sourceRoastId" in selection.basis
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
    startingPoint: startingPointStateFor({
      selection,
      lot,
      profileId: profile.id,
      roasts: allRoasts,
      lotById: repository.lotById,
      manual,
    }),
    sameLotPlanBasis: source?.planSnapshot
      ? {
          kind: selection.basis.kind,
          sourceRoastId: source.id,
          sourceBatch: source.batch,
          sourceProfileRevision: source.planSnapshot.resolvedPlan.profileRevision,
          sourceCupGoal: source.planSnapshot.decision.cupGoal,
          sequenceBasis: sequenceBasisOf(source.technicalAssessment),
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
