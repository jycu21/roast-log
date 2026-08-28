import { ADVISOR_RULES, type OutcomeValue } from "../../../entities/roast/outcome";
import type { CupGoalValue } from "../../../entities/roast/cup-goal";
import { technicalEligibilityFor } from "../../../entities/roast/evidence-eligibility";
import type { TechnicalRoastAssessment } from "../../../entities/roast/technical-assessment";

/**
 * What this roaster's own history actually says about a measurement.
 *
 * The point of this module is to replace an invented constant with evidence —
 * so it is built to be honest about how little evidence there usually is.
 *
 * THREE RULES IT EXISTS TO ENFORCE:
 *
 * 1. It returns PRIMITIVES, not a verdict. n, the raw values, the quartiles.
 *    Whether three readings deserve to be printed as an interquartile range is
 *    a presentation decision, and presenting `IQR 5.9–6.15` off three roasts
 *    makes sparse data look like a distribution.
 *
 * 2. Candidate selection is a POLICY, injected. Today it is "same batch size,
 *    same cup goal". Later it will weigh density, moisture, process and the
 *    lot's heat tolerance. The statistics must not care why a roast was
 *    considered comparable, or swapping the policy means rewriting them.
 *
 * 3. Rejections are evidence. Learning only from approved roasts gives you a
 *    cluster with no edges — you would know 6°C worked and nothing about
 *    whether 5°C is too little. Under- and over-developed rejections are what
 *    turn a cluster into a window.
 *
 * WHAT IT DELIBERATELY DOES NOT DO: decide anything. Nothing here changes a
 * recommendation. The plan step shows this beside the heuristic estimate and
 * the roaster adopts it explicitly, because the dataset is small, highly
 * correlated, and about one machine.
 */

/** Just enough of a roast to compare and classify. */
export interface EvidenceRoast {
  id: string;
  greenLotId: string;
  /**
   * THE numeric-evidence key. Null for a roast logged before profiles existed,
   * which keeps it visible everywhere else and out of every numeric pool.
   */
  machineBatchProfileId: string | null;
  cupGoal: CupGoalValue | null;
  /** The measurement under study — ΔBT today, others later. */
  value: number | null;
  primaryOutcome: OutcomeValue | null;
  /** Reference roasts carry an explicit verdict; most roasts do not. */
  approved: boolean;
  /** Optional for legacy records; when present its review state is reported. */
  technicalAssessment?: TechnicalRoastAssessment | null;
}

export interface EvidenceTarget {
  id: string;
  greenLotId: string;
  machineBatchProfileId: string | null;
  cupGoal: CupGoalValue | null;
}

/**
 * Decides which past roasts count as comparable. Swapped wholesale when
 * similarity lands; the statistics below never inspect its reasoning.
 */
export type MatchingPolicy = (
  target: EvidenceTarget,
  candidate: EvidenceRoast,
) => boolean;

/**
 * The only policy today: identical batch PROFILE and cup goal.
 *
 * The profile is a HARD boundary rather than a weighting. A bead-probe reading
 * at 600 g and at 1000 g are not the same measurement — mass and thermal lag
 * differ — and neither are readings from two different machines at the same
 * weight.
 *
 * IT MUST BE THE PROFILE, NOT THE WEIGHT. Comparing greenInGrams pooled a
 * Probat P12 roast at 600 g with a Kaleido M10 roast at 600 g and averaged
 * their probe readings, which was invisible only because the demo data never
 * left the M10. The profile the roaster CHOSE is recorded on the plan; the
 * weight is what the scale said afterwards.
 *
 * A null profile matches nothing, including another null. "Not recorded" is not
 * a group.
 */
/**
 * THE profile boundary. Every measurement policy goes through this — none
 * writes its own `===`.
 *
 * There will be eight measurements with eight selection policies, and eight
 * hand-written comparisons is eight chances for one of them to forget that null
 * does not match null. One primitive means the rule is stated once and every
 * policy inherits it, including the ones not written yet.
 *
 * BOTH SIDES MUST BE RECORDED. A null profile matches nothing — not a real
 * profile, and not another null. "Not recorded" is not a group: one unknown may
 * be a Probat at 5 kg and another an M10 at 500 g, and pooling them would build
 * an evidence set out of the single fact that says they are incomparable.
 *
 * The target null-check below is REDUNDANT with the equality — a non-null
 * candidate equal to the target proves the target is non-null too, and removing
 * it changes no result. It stays because it states the rule the equality only
 * implies, and because it becomes load-bearing the moment the comparison is
 * ever loosened (normalised ids, a prefix match, anything not strict equality).
 */
export const sameProfile = (
  target: Pick<EvidenceTarget, "machineBatchProfileId">,
  candidate: Pick<EvidenceRoast, "machineBatchProfileId">,
): boolean =>
  target.machineBatchProfileId != null &&
  candidate.machineBatchProfileId != null &&
  candidate.machineBatchProfileId === target.machineBatchProfileId;

export const exactProfileAndGoal: MatchingPolicy = (target, candidate) =>
  candidate.id !== target.id &&
  sameProfile(target, candidate) &&
  candidate.cupGoal != null &&
  candidate.cupGoal === target.cupGoal;

export interface EvidenceGroup {
  n: number;
  /**
   * How many DISTINCT coffees the group covers. Ten roasts of one Sumatra is
   * not ten pieces of evidence about how a cup goal behaves, and a bare count
   * hides that.
   */
  uniqueCoffeeCount: number;
  /** Ascending. Printed verbatim when n is small. */
  values: number[];
  median: number | null;
  q1: number | null;
  q3: number | null;
  min: number | null;
  max: number | null;
}

export interface ObservedEvidence {
  /** Roasts that were cupped and judged worth repeating. */
  approved: EvidenceGroup;
  /** Rejected with an outcome our own rules fix by ADDING development. */
  rejectedUnder: EvidenceGroup;
  /** Rejected with an outcome our own rules fix by SHORTENING development. */
  rejectedOver: EvidenceGroup;
  /**
   * Comparable roasts excluded from the directional groups because their
   * outcome is fixed at the charge or Maillard end. Reported so the count is
   * not silently different from what the roaster can see in the log.
   */
  excludedCount: number;
  /** Informational only; observed measurement history is not silently hidden. */
  technicalReviews: readonly {
    roastId: string;
    status: "EXCLUDED" | "NEEDS_REVIEW";
    reasons: readonly string[];
  }[];
}

const EMPTY_GROUP: EvidenceGroup = {
  n: 0,
  uniqueCoffeeCount: 0,
  values: [],
  median: null,
  q1: null,
  q3: null,
  min: null,
  max: null,
};

/**
 * Linear-interpolation quantile, the same definition numpy and R type 7 use.
 * Chosen because it is the least surprising when someone checks the maths by
 * hand against a short list.
 */
function quantile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0]!;
  const position = (sorted.length - 1) * p;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  const lowValue = sorted[low]!;
  if (low === high) return lowValue;
  return lowValue + (sorted[high]! - lowValue) * (position - low);
}

function summarise(roasts: EvidenceRoast[]): EvidenceGroup {
  const values = roasts
    .map((roast) => roast.value)
    .filter((value): value is number => value != null)
    .sort((a, b) => a - b);

  if (values.length === 0) return { ...EMPTY_GROUP };

  return {
    n: values.length,
    uniqueCoffeeCount: new Set(roasts.map((roast) => roast.greenLotId)).size,
    values,
    median: quantile(values, 0.5),
    q1: quantile(values, 0.25),
    q3: quantile(values, 0.75),
    min: values[0]!,
    max: values.at(-1)!,
  };
}

export function getObservedEvidence({
  target,
  candidates,
  matchingPolicy = exactProfileAndGoal,
}: {
  target: EvidenceTarget;
  candidates: readonly EvidenceRoast[];
  matchingPolicy?: MatchingPolicy;
}): ObservedEvidence {
  const comparable = candidates.filter(
    (candidate) =>
      candidate.value != null && matchingPolicy(target, candidate),
  );

  const approved: EvidenceRoast[] = [];
  const under: EvidenceRoast[] = [];
  const over: EvidenceRoast[] = [];
  let excludedCount = 0;

  for (const roast of comparable) {
    if (roast.approved) {
      approved.push(roast);
      continue;
    }
    // Direction comes from the advisor's own rule table, so the two systems
    // cannot drift into disagreeing about what "Grassy" means.
    const direction = roast.primaryOutcome
      ? ADVISOR_RULES[roast.primaryOutcome].development
      : "OTHER";
    if (direction === "UNDER") under.push(roast);
    else if (direction === "OVER") over.push(roast);
    else excludedCount += 1;
  }

  return {
    approved: summarise(approved),
    rejectedUnder: summarise(under),
    rejectedOver: summarise(over),
    excludedCount,
    technicalReviews: comparable.flatMap((roast) => {
      if (roast.technicalAssessment === undefined) return [];
      const eligibility = technicalEligibilityFor(
        "MEASUREMENT_LEARNING",
        roast.technicalAssessment,
      );
      return eligibility.status === "ELIGIBLE"
        ? []
        : [{ roastId: roast.id, status: eligibility.status, reasons: eligibility.reasons }];
    }),
  };
}

/**
 * A range the roaster may CHOOSE to adopt, or null when the evidence is too
 * thin to state one.
 *
 * The threshold is a UX policy constant, not a statistical result — there is no
 * sample size at which a personal roast log becomes significant, and dressing
 * one up as a confidence level would repeat exactly the mistake this module
 * exists to correct. Six roasts across two coffees is simply the point at which
 * printing a middle-50% band stops feeling like false precision.
 *
 * Nothing calls this automatically. The plan step offers it; the roaster applies
 * it.
 */
export const SUGGESTION_MIN_ROASTS = 6;
export const SUGGESTION_MIN_COFFEES = 2;

export function suggestedRange(
  evidence: ObservedEvidence,
): { low: number; high: number } | null {
  const { approved } = evidence;
  if (
    approved.n < SUGGESTION_MIN_ROASTS ||
    approved.uniqueCoffeeCount < SUGGESTION_MIN_COFFEES ||
    approved.q1 == null ||
    approved.q3 == null
  ) {
    return null;
  }
  return { low: approved.q1, high: approved.q3 };
}

/**
 * How much evidence exists, as a factual statement rather than a confidence
 * grade. "4 roasts · 2 coffees" is something the reader can weigh; "medium
 * confidence" is a number we invented wearing a lab coat.
 */
export const describeEvidence = (group: EvidenceGroup): string =>
  group.n === 0
    ? "no comparable roasts yet"
    : `${group.n} ${group.n === 1 ? "roast" : "roasts"} · ${group.uniqueCoffeeCount} ${
        group.uniqueCoffeeCount === 1 ? "coffee" : "coffees"
      }`;
