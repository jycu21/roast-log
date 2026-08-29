import type { MachineBatchProfile } from "../../../entities/roast/batch-profile";
import type { BatchPriorProfileState } from "../../../entities/roast/batch-prior";
import type { CupGoalOffsets } from "../../../entities/roast/cup-goal";
import type { RoastCorrection } from "../../../entities/roast/control-sequence";
import type { FirstRoastDecision, GreenCoffeeFeatures } from "../../../entities/roast/generic-v1";
import { canGenerateFirstRoastPlan, type Machine } from "../../../entities/roast/machine";
import {
  resolvePlan,
  type BorrowedStartingPoint,
  type ResolvedPlan,
  type ResolvedStep,
} from "../../../entities/roast/resolve-plan";
import { sameProfile } from "./observed-evidence";
import {
  technicalEligibilityFor,
  type EvidenceEligibility,
} from "../../../entities/roast/evidence-eligibility";
import type { TechnicalRoastAssessment } from "../../../entities/roast/technical-assessment";

/**
 * Which plan to open on, and why.
 *
 * The two halves behave differently ON PURPOSE:
 *
 *   THIS lot's history CHANGES the plan. Once a roast of this coffee on this
 *   profile is worth building on, the next plan starts from that roast — by
 *   copying ONE roast, never averaging several. Three roasts of a lot are three
 *   experiments; their mean is a curve nobody ran.
 *
 *   OTHER lots choose an INTENTION, never a number. The green rule picks the
 *   biases and other lots may correct them by vote, but nothing numeric crosses
 *   a lot or a profile.
 */

export interface AcceptedChange {
  kind: string;
  value: number;
}

export interface SameLotRoast {
  id: string;
  batch: string;
  machineBatchProfileId: string | null;
  cuppingVerdict: string;
  isReference: boolean;
  reachedDrop: boolean;
  /** null = not recorded · [] = confirmed clean · [...] = deviations. */
  corrections: readonly RoastCorrection[] | null;
  advisorState: string | null;
  acceptedChange: AcceptedChange | null;
  /**
   * The immutable plan snapshot this roast actually started from.
   *
   * Old/imported roasts may not have one. They stay visible, but without a
   * stored resolved plan there is no executable basis to copy.
   */
  resolvedPlan?: ResolvedPlan | null;
  executedSequence: readonly ResolvedStep[];
  /** Why the stored plan and corrections could not be materialised. */
  materializationError?: string | null;
  technicalAssessment?: TechnicalRoastAssessment | null;
}

export interface HistoryEntry extends SameLotRoast {
  usable: boolean;
  unusableBecause: string | null;
  /** Informational until an approved technical rule makes it disqualifying. */
  technicalEligibility: EvidenceEligibility;
}

export type SelectionBasis =
  | { kind: "COPIED_FROM_REFERENCE"; sourceRoastId: string }
  | { kind: "COPIED_FROM_ONLY_APPROVED"; sourceRoastId: string }
  | { kind: "COPIED_FROM_USER_CHOICE"; sourceRoastId: string }
  | { kind: "COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE"; sourceRoastId: string }
  /**
   * A roast of ANOTHER coffee, chosen by the operator as a deliberate analogy.
   *
   * It sits apart from every COPIED_FROM_* kind above on purpose. Those are the
   * engine concluding something from this lot's own history; this one is the
   * engine recording that a human decided something the engine cannot know.
   */
  | { kind: "MANUAL_STARTING_POINT"; sourceRoastId: string }
  | { kind: "SEVERAL_APPROVED_CHOOSE_ONE" }
  | { kind: "SAME_LOT_NOTHING_SUITABLE" }
  | { kind: "GREEN_RULE_ONLY"; chosenByUser: boolean }
  | { kind: "GREEN_RULE_WITH_HISTORY"; chosenByUser: boolean }
  | { kind: "NO_HEURISTIC_CONFIGURED" };

/**
 * MECHANICALLY VALID: it has an executed sequence, it reached drop, its
 * corrections are [] or [...] and never null, and every correction applies
 * deterministically. Failing any of these does not hide the roast — it is
 * shown, with the reason it cannot be built on.
 */
export const copyUsability = (
  roast: SameLotRoast,
  planningProfileId: string | null,
): { usable: boolean; unusableBecause: string | null } => {
  // THE HARD BOUNDARY FIRST, before any reference or approval flag is
  // consulted. A reference at 600 g belongs on an 800 g plan's screen and must
  // not win the reference branch: its numbers are 600 g numbers.
  if (!sameProfile({ machineBatchProfileId: planningProfileId }, roast))
    return {
      usable: false,
      unusableBecause:
        roast.machineBatchProfileId == null
          ? "Its batch profile was not recorded — shown as history, excluded from this plan."
          : "Roasted on a different batch profile — shown as history, excluded from this plan.",
    };
  if (roast.materializationError)
    return { usable: false, unusableBecause: roast.materializationError };
  if (!roast.reachedDrop)
    return { usable: false, unusableBecause: "This roast never reached drop." };
  if (roast.corrections == null)
    return {
      usable: false,
      unusableBecause:
        "Changes during this roast were not recorded, so its executed sequence is unknown.",
    };
  if (roast.corrections.some((c) => c.kind === "OTHER"))
    return {
      usable: false,
      unusableBecause: "It carries a note that cannot be applied automatically — confirm it first.",
    };
  return { usable: true, unusableBecause: null };
};

export interface Selection {
  basis: SelectionBasis;
  finalChargeBias: string | null;
  finalEarlyEnergyBias: string | null;
  resolved: ResolvedPlan | { resolvedSequence: readonly ResolvedStep[]; resolvedCharge: unknown } | null;
  appliedChange: AcceptedChange | null;
  history: readonly HistoryEntry[];
  choices: readonly HistoryEntry[] | null;
  actions: readonly { kind: string; label: string }[];
  record: {
    batchPrior: BatchPriorProfileState | null;
    heuristicId: string | null;
    heuristicVersion: string | null;
    machineBatchProfileId: string | null;
    profileRevision: number | null;
    cupGoal: string;
    featuresUsed: FirstRoastDecision["featuresUsed"];
    featuresIgnored: FirstRoastDecision["featuresIgnored"];
    chargeRows: FirstRoastDecision["chargeRows"];
    earlyEnergyRows: FirstRoastDecision["earlyEnergyRows"];
    context: FirstRoastDecision["context"];
    initialChargeBias: string | null;
    initialEarlyEnergyBias: string | null;
    finalChargeBias: string | null;
    finalEarlyEnergyBias: string | null;
  };
}

const emptyRecord = (cupGoal: string) => ({
  batchPrior: null,
  heuristicId: null,
  heuristicVersion: null,
  machineBatchProfileId: null,
  profileRevision: null,
  cupGoal,
  featuresUsed: [],
  featuresIgnored: [],
  chargeRows: [],
  earlyEnergyRows: [],
  context: [],
  initialChargeBias: null,
  initialEarlyEnergyBias: null,
  finalChargeBias: null,
  finalEarlyEnergyBias: null,
});

export const selectFirstRoast = (input: {
  machine: Machine;
  profile: MachineBatchProfile | null;
  heuristic: {
    id: string;
    version: string;
    choose: (g: GreenCoffeeFeatures) => FirstRoastDecision;
  } | null;
  green: GreenCoffeeFeatures;
  cupGoal: string;
  cupGoalOffsets: CupGoalOffsets;
  sameLot: readonly SameLotRoast[];
  shortlist: readonly unknown[];
  /** Set once the roaster picks one of the two actions branch 5 offers. */
  explicitAction?: { kind: string; roastId?: string };
  /**
   * A roast of another coffee the operator chose by hand, ALREADY VALIDATED by
   * the application: same MachineBatchProfile.id, allowed classification,
   * mechanically usable sequence. This function composes it; it does not decide
   * whether it was allowed, because the client is not the authority on that.
   */
  startingPoint?: BorrowedStartingPoint & { sourceRoastId: string };
  correction?: { chargeBias: string; earlyEnergyBias: string; corrected: readonly string[] };
  /**
   * Application orchestration supplies history correction here. It is called
   * only after the same-lot branch has declined to provide a basis, so a
   * reference roast never causes the green heuristic to run as discarded work.
   */
  correctDecision?: (decision: FirstRoastDecision) => {
    chargeBias: string;
    earlyEnergyBias: string;
    corrected: readonly string[];
  };
}): Selection => {
  const { machine, profile, heuristic, green, cupGoal, cupGoalOffsets, sameLot } = input;

  const history: HistoryEntry[] = sameLot.map((r) => ({
    ...r,
    ...copyUsability(r, profile?.id ?? null),
    technicalEligibility: technicalEligibilityFor(
      "SAME_LOT_COPY",
      r.technicalAssessment ?? null,
    ),
  }));

  const base = {
    history,
    choices: null,
    actions: [],
    appliedChange: null,
    finalChargeBias: null,
    finalEarlyEnergyBias: null,
    resolved: null,
    record: emptyRecord(cupGoal),
  };

  if (!canGenerateFirstRoastPlan(machine, profile) || heuristic == null)
    return { ...base, basis: { kind: "NO_HEURISTIC_CONFIGURED" } };

  const usable = history.filter((h) => h.usable);
  const startingFresh = input.explicitAction?.kind === "START_FRESH_FROM_PROFILE";

  /**
   * Branch 5 turns on whether this lot has been roasted ON THIS PROFILE, not on
   * whether it has been roasted at all.
   *
   * A roast at 600 g is real history and belongs on an 800 g plan's screen, but
   * this lot is genuinely new to the 800 g profile — the green rule is the
   * right answer, with the 600 g roast shown beside it. Whereas a roast ON this
   * profile that merely cannot be copied (corrections unrecorded, an OTHER
   * note, never reached drop) means the lot is NOT new here, and answering with
   * a rule that has never seen it while its own roasts sit unread is the
   * failure branch 5 exists to prevent.
   */
  const onThisProfile = history.filter(
    (h) => profile != null && h.machineBatchProfileId === profile.id,
  );

  /**
   * THE SAME-LOT BRANCH, in order. First match wins.
   *
   * Branch 4 is controlled iteration BEFORE cupping — ordinary roast #2 — and
   * it is why 3 and 5 do not swallow every uncupped lot.
   */
  const copy = (
    kind:
      | "COPIED_FROM_REFERENCE"
      | "COPIED_FROM_ONLY_APPROVED"
      | "COPIED_FROM_USER_CHOICE"
      | "COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE",
    from: HistoryEntry,
  ): Selection => ({
    ...base,
    basis: { kind, sourceRoastId: from.id },
    // The plan is the EXECUTED sequence: the old plan plus what was corrected
    // while it ran. Copying only the old plan would discard the very adjustment
    // that made the roast worth repeating.
    resolved: from.resolvedPlan
      ? { ...from.resolvedPlan, resolvedSequence: from.executedSequence }
      : { resolvedSequence: from.executedSequence, resolvedCharge: null },
    appliedChange: kind === "COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE" ? from.acceptedChange : null,
  });

  if (!startingFresh && input.explicitAction?.kind === "BUILD_ON_ROAST") {
    const chosen = usable.find((h) => h.id === input.explicitAction?.roastId);
    if (chosen) return copy("COPIED_FROM_USER_CHOICE", chosen);
  }

  if (!startingFresh && onThisProfile.length > 0) {
    const reference = usable.find((h) => h.isReference && h.cuppingVerdict === "APPROVED");
    if (reference) return copy("COPIED_FROM_REFERENCE", reference);

    const approved = usable.filter((h) => h.cuppingVerdict === "APPROVED");
    if (approved.length === 1) return copy("COPIED_FROM_ONLY_APPROVED", approved[0]!);
    if (approved.length > 1)
      return {
        ...base,
        basis: { kind: "SEVERAL_APPROVED_CHOOSE_ONE" },
        choices: approved,
        actions: [
          { kind: "BUILD_ON_ROAST", label: "Build on one of these roasts" },
          { kind: "START_FRESH_FROM_PROFILE", label: "Start fresh from this profile" },
        ],
      };

    const accepted = usable.find((h) => h.advisorState === "ACCEPTED" && h.acceptedChange != null);
    if (accepted) return copy("COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE", accepted);

    /**
     * BRANCH 5 PRODUCES NO PLAN, AND THAT IS THE POINT. It must never promote
     * an unjudged roast to reference, and never behave as though the coffee had
     * never been roasted — falling back to the green rule would answer a
     * question about THIS lot with a rule that has never seen it, while the
     * lot's own roasts sit unread on the screen.
     */
    return {
      ...base,
      basis: { kind: "SAME_LOT_NOTHING_SUITABLE" },
      actions: [
        { kind: "BUILD_ON_ROAST", label: "Build on one of these roasts" },
        { kind: "START_FRESH_FROM_PROFILE", label: "Start fresh from this profile" },
      ],
    };
  }

  /**
   * THE MANUAL STARTING POINT, between the same-lot branch and the green rule,
   * and reachable from nowhere else.
   *
   * Above it, this lot's own history on this profile answers the question and
   * a borrowed guess has nothing to add. Below it, the green rule is the
   * DEFAULT and stays the default: nothing here runs unless the operator asked
   * for it by name, and "start fresh" wins outright, so the cold-start path is
   * never quietly diverted by a candidate somebody merely looked at.
   *
   * What it borrows is a sequence and a charge. What it does NOT borrow is the
   * source coffee's density, moisture, cup goal, lot identity or approval —
   * none of which are even in `BorrowedStartingPoint`, so there is nothing to
   * leak. The phase windows below still come from THIS profile and THIS goal.
   */
  if (!startingFresh && input.startingPoint) {
    const { sourceRoastId, ...borrowed } = input.startingPoint;
    return {
      ...base,
      basis: { kind: "MANUAL_STARTING_POINT", sourceRoastId },
      resolved: resolvePlan({
        machine,
        profile: profile!,
        cupGoal: cupGoalOffsets,
        heuristic,
        startingPoint: borrowed,
      }),
      record: {
        ...emptyRecord(cupGoal),
        // The policy that was in force when the choice was recorded. No green
        // decision was made, so every feature and row below stays empty — an
        // empty list is the truth, and inventing rows would describe reasoning
        // that never happened.
        heuristicId: heuristic.id,
        heuristicVersion: heuristic.version,
        machineBatchProfileId: profile!.id,
        profileRevision: profile!.revision,
        batchPrior: profile!.batchPrior ? structuredClone(profile!.batchPrior) : null,
      },
    };
  }

  // The green rule. Either no same-lot history is usable, or the roaster said
  // explicitly to start fresh — in which case it is LABELLED as their choice.
  const decision = heuristic.choose(green);
  const corrected = input.correctDecision?.(decision) ?? input.correction;
  const finalChargeBias = corrected?.chargeBias ?? decision.chargeBias;
  const finalEarlyEnergyBias = corrected?.earlyEnergyBias ?? decision.earlyEnergyBias;

  const resolved = resolvePlan({
    machine,
    profile: profile!,
    chargeBias: finalChargeBias as never,
    earlyEnergyBias: finalEarlyEnergyBias as never,
    cupGoal: cupGoalOffsets,
    heuristic,
  });

  return {
    ...base,
    basis:
      corrected && corrected.corrected.length > 0
        ? { kind: "GREEN_RULE_WITH_HISTORY", chosenByUser: startingFresh }
        : { kind: "GREEN_RULE_ONLY", chosenByUser: startingFresh },
    finalChargeBias,
    finalEarlyEnergyBias,
    resolved,
    record: {
      batchPrior: profile!.batchPrior ? structuredClone(profile!.batchPrior) : null,
      // From the policy that was ACTUALLY INVOKED, not from the decision's
      // self-report. generic-v1's `choose` closes over its own module constant,
      // so a decision made under a pinned or rolled-back policy would otherwise
      // stamp today's version onto a plan that policy never produced.
      heuristicId: heuristic.id,
      heuristicVersion: heuristic.version,
      machineBatchProfileId: profile!.id,
      profileRevision: profile!.revision,
      cupGoal,
      featuresUsed: decision.featuresUsed,
      featuresIgnored: decision.featuresIgnored,
      chargeRows: decision.chargeRows,
      earlyEnergyRows: decision.earlyEnergyRows,
      context: decision.context,
      initialChargeBias: decision.chargeBias,
      initialEarlyEnergyBias: decision.earlyEnergyBias,
      finalChargeBias,
      finalEarlyEnergyBias,
    },
  };
};
