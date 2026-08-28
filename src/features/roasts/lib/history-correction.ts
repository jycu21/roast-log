import type { BiasValue } from "../../../entities/roast/batch-profile";
import type { BandValue, GreenCoffeeFeatures } from "../../../entities/roast/generic-v1";
import { technicalEligibilityFor } from "../../../entities/roast/evidence-eligibility";
import type { TechnicalRoastAssessment } from "../../../entities/roast/technical-assessment";

type Axis = "charge" | "earlyEnergy";

/** Just enough of a heuristic to ask it who may vote. */
export interface VotingHeuristic {
  id: string;
  version: string;
  votingPolicy: {
    reasons: readonly string[];
    charge: {
      measurement: keyof GreenCoffeeFeatures;
      band: (v: number | null) => BandValue | null;
      eligible: (target: number | null, candidate: number | null) => boolean;
    };
    earlyEnergy: {
      measurement: keyof GreenCoffeeFeatures;
      band: (v: number | null) => BandValue | null;
      eligible: (target: number | null, candidate: number | null) => boolean;
    };
  };
}

export interface CandidateRoast {
  lotId: string;
  roastId: string;
  batch: string;
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
  reasons: readonly string[];
  isReference: boolean;
  cuppingVerdict: string;
  /** The bias this roast's PLAN recorded. Null for plans that stored none. */
  finalChargeBias: BiasValue | null;
  finalEarlyEnergyBias: BiasValue | null;
  /** Present only so tests can prove nothing reads it. */
  chargeTempC?: number | null;
  technicalAssessment?: TechnicalRoastAssessment | null;
}

export interface AxisEligibility {
  measurement: keyof GreenCoffeeFeatures;
  candidateValue: number;
  targetValue: number;
  band: BandValue;
  heuristicId: string;
  heuristicVersion: string;
}

export interface LotVote {
  lotId: string;
  roastId: string;
  batch: string;
  axis: Axis;
  bias: BiasValue;
  shortlistReasons: readonly string[];
  eligibility: AxisEligibility;
}

export interface DisplayedEntry {
  lotId: string;
  batch: string;
  reasons: readonly string[];
  chargeVoteBlockedBecause: string | null;
  earlyEnergyVoteBlockedBecause: string | null;
}

export interface HistoryCorrection {
  chargeBias: BiasValue;
  earlyEnergyBias: BiasValue;
  chargeVotes: readonly LotVote[];
  earlyEnergyVotes: readonly LotVote[];
  displayed: readonly DisplayedEntry[];
  corrected: readonly Axis[];
  reason: string | null;
}

const MEASUREMENT_OF: Record<Axis, "densityGramsPerLitre" | "moisturePct"> = {
  charge: "densityGramsPerLitre",
  earlyEnergy: "moisturePct",
};

const BIAS_FIELD: Record<Axis, "finalChargeBias" | "finalEarlyEnergyBias"> = {
  charge: "finalChargeBias",
  earlyEnergy: "finalEarlyEnergyBias",
};

/**
 * TWO SEPARATE PERMISSIONS, and both are required.
 *
 *   1. PHYSICAL ADMISSION — the entry reached the shortlist by a question that
 *      compares MEASUREMENTS, not by one that compares words a human typed.
 *   2. AXIS ELIGIBILITY   — its value on the measurement THIS axis reads sits
 *      in the same band as the target's.
 *
 * Dropping (1) would reopen the process backdoor by a different door. Process
 * would not decide the bias — it would decide WHO IS IN THE ELECTORATE, which
 * comes to the same thing. A washed coffee whose density happens to match the
 * target passes (2) on its own; it must still not vote.
 *
 * Dropping (2) would let a lot nearest by moisture correct charge, recombining
 * the axes generic-v1 deliberately separated.
 */
const admitted = (heuristic: VotingHeuristic, candidate: CandidateRoast): boolean =>
  candidate.reasons.some((r) => heuristic.votingPolicy.reasons.includes(r));

/**
 * ONE REPRESENTATIVE PER LOT, chosen BEFORE its bias is consulted.
 *
 * The reference roast wins; failing that, a single approved roast; failing
 * that, the lot abstains. If the chosen representative turns out to have no
 * stored bias, the lot abstains too — it does NOT fall through to another
 * roast, because "the reference wins" would then quietly stop being true
 * exactly when its data is inconvenient, and the vote would come from a roast
 * the roaster never nominated.
 */
const representativeOf = (
  roasts: readonly CandidateRoast[],
): { roast: CandidateRoast | null; reason: string | null } => {
  const judged = roasts.filter((r) => r.cuppingVerdict === "APPROVED");
  if (judged.length === 0)
    return { roast: null, reason: "No roast of this lot is marked worth repeating." };

  const reference = judged.find((r) => r.isReference);
  if (reference) return { roast: reference, reason: null };
  if (judged.length === 1) return { roast: judged[0]!, reason: null };
  return {
    roast: null,
    reason: "Several roasts of this lot are approved and none is the reference — ambiguous.",
  };
};

export const correctFromHistory = (input: {
  target: { densityGramsPerLitre: number | null; moisturePct: number | null };
  green: { chargeBias: BiasValue; earlyEnergyBias: BiasValue };
  relevant: readonly CandidateRoast[];
  heuristic: VotingHeuristic;
}): HistoryCorrection => {
  const { target, green, relevant, heuristic } = input;

  const lots = [...new Set(relevant.map((r) => r.lotId))];
  const blocked = new Map<string, { charge: string | null; earlyEnergy: string | null }>();
  const votes: Record<Axis, LotVote[]> = { charge: [], earlyEnergy: [] };

  for (const lotId of lots) {
    const roasts = relevant.filter((r) => r.lotId === lotId);
    const first = roasts[0]!;
    const { roast: representative, reason: abstainReason } = representativeOf(roasts);
    const entry = { charge: null as string | null, earlyEnergy: null as string | null };

    for (const axis of ["charge", "earlyEnergy"] as const) {
      const measurement = MEASUREMENT_OF[axis];
      const policy = heuristic.votingPolicy[axis];

      if (representative?.technicalAssessment !== undefined) {
        const technical = technicalEligibilityFor(
          "HISTORY_CORRECTION",
          representative.technicalAssessment,
        );
        if (technical.status !== "ELIGIBLE") {
          entry[axis] = `Technical eligibility ${technical.status.toLowerCase().replace("_", " ")}: ${technical.reasons.join(" ")}`;
          continue;
        }
      }

      if (!admitted(heuristic, first)) {
        entry[axis] = "Listed on process alone — no measured basis, so no vote.";
        continue;
      }
      if (!policy.eligible(target[measurement], first[measurement])) {
        entry[axis] =
          `Its ${measurement === "densityGramsPerLitre" ? "density" : "moisture"} band differs from this coffee's — no vote on ${axis === "charge" ? "charge" : "early energy"}.`;
        continue;
      }
      if (!representative) {
        entry[axis] = abstainReason;
        continue;
      }
      const bias = representative[BIAS_FIELD[axis]];
      if (bias == null) {
        // NO FALLTHROUGH. The representative was already chosen.
        entry[axis] = "Its plan has no recorded decision for this — no vote.";
        continue;
      }

      const band = policy.band(target[measurement])!;
      votes[axis].push({
        lotId,
        roastId: representative.roastId,
        batch: representative.batch,
        axis,
        bias,
        shortlistReasons: first.reasons,
        eligibility: {
          measurement,
          candidateValue: first[measurement]!,
          targetValue: target[measurement]!,
          band,
          heuristicId: heuristic.id,
          heuristicVersion: heuristic.version,
        },
      });
    }
    blocked.set(lotId, entry);
  }

  /**
   * AGREEMENT, per axis, over ITS OWN eligible set. Product policy, not proof:
   * at least two distinct lots, unanimous, and differing from the green choice.
   */
  const settle = (axis: Axis): { bias: BiasValue; corrected: boolean; reason: string | null } => {
    const cast = votes[axis];
    const startingPoint = axis === "charge" ? green.chargeBias : green.earlyEnergyBias;
    if (cast.length < 2) return { bias: startingPoint, corrected: false, reason: null };

    const unanimous = cast.every((v) => v.bias === cast[0]!.bias);
    if (!unanimous)
      return {
        bias: startingPoint,
        corrected: false,
        reason: `Your ${axis === "charge" ? "charge" : "early-energy"}-eligible lots disagree — no history correction applied.`,
      };

    const agreed = cast[0]!.bias;
    return agreed === startingPoint
      ? { bias: startingPoint, corrected: false, reason: null }
      : { bias: agreed, corrected: true, reason: null };
  };

  const charge = settle("charge");
  const earlyEnergy = settle("earlyEnergy");

  return {
    chargeBias: charge.bias,
    earlyEnergyBias: earlyEnergy.bias,
    chargeVotes: votes.charge,
    earlyEnergyVotes: votes.earlyEnergy,
    displayed: lots.map((lotId) => {
      const first = relevant.find((r) => r.lotId === lotId)!;
      const entry = blocked.get(lotId)!;
      return {
        lotId,
        batch: first.batch,
        reasons: first.reasons,
        chargeVoteBlockedBecause: entry.charge,
        earlyEnergyVoteBlockedBecause: entry.earlyEnergy,
      };
    }),
    corrected: [
      ...(charge.corrected ? (["charge"] as const) : []),
      ...(earlyEnergy.corrected ? (["earlyEnergy"] as const) : []),
    ],
    reason: charge.reason ?? earlyEnergy.reason,
  };
};
