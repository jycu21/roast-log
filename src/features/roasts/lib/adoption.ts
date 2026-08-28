import { technicalEligibilityFor } from "../../../entities/roast/evidence-eligibility";
import type { TechnicalRoastAssessment } from "../../../entities/roast/technical-assessment";
import type { SourceClassification } from "../../../entities/roast/source-classification";

/**
 * Two different actions with two different bars. Conflating them makes same-lot
 * adoption impossible, which an earlier draft did.
 *
 *   USE FOR THIS PLAN            everyday. One plan. Promotes nothing.
 *   REVIEW FOR MACHINE DEFAULT   strong. Changes what the machine claims.
 */

export interface Reading {
  roastId: string;
  batch: string;
  greenLotId: string;
  value: number;
  /** Optional on legacy records. When present it cannot be silently ignored. */
  technicalAssessment?: TechnicalRoastAssessment | null;
  /** Optional only for legacy records that predate explicit provenance. */
  sourceClassification?: SourceClassification;
}

/**
 * The bar for a MACHINE DEFAULT, and what it is for.
 *
 * It must span multiple coffees, because the claim is about the PROFILE, not
 * about one lot: six roasts of one Sumatra say something about that Sumatra.
 */
export const MACHINE_DEFAULT_THRESHOLD = { roasts: 6, distinctLots: 2 } as const;

export interface UseForThisPlan {
  available: boolean;
  /** The reading that would be adopted — one named roast's, never a summary. */
  value: number | null;
  options: readonly Reading[];
  /** Informational: no unapproved rule silently removes a same-lot reading. */
  technicalReviews: readonly {
    roastId: string;
    status: "EXCLUDED" | "NEEDS_REVIEW";
    reasons: readonly string[];
  }[];
  summary: string;
}

export interface ReviewForMachineDefault {
  available: boolean;
  /** Always true when available. Crossing a threshold writes nothing. */
  requiresApproval: boolean;
  reason: string | null;
  evidenceReviewed: {
    measurement: string;
    n: number;
    distinctLots: number;
    values: readonly number[];
  } | null;
  technicalExclusions: readonly {
    roastId: string;
    status: "EXCLUDED" | "NEEDS_REVIEW";
    reasons: readonly string[];
  }[];
}

export const adoptionOffers = (input: {
  measurement: string;
  /** This exact lot, on this profile. */
  sameLot: readonly Reading[];
  /** Every lot on this profile, including this one. */
  sameProfile: readonly Reading[];
}): { useForThisPlan: UseForThisPlan; reviewForMachineDefault: ReviewForMachineDefault } => {
  const { measurement, sameLot, sameProfile } = input;

  const planTechnicalReviews = sameLot.flatMap((reading) => {
    if (reading.technicalAssessment === undefined) return [];
    const eligibility = technicalEligibilityFor(
      "MEASUREMENT_LEARNING",
      reading.technicalAssessment,
    );
    return eligibility.status === "ELIGIBLE"
      ? []
      : [{ roastId: reading.roastId, status: eligibility.status, reasons: eligibility.reasons }];
  });

  // Legacy readings predate the technical model and preserve current behavior.
  // Once an assessment is present, however, a concern cannot silently enter a
  // machine-calibration pool: it is excluded or surfaced for explicit review.
  const technicalExclusions: {
    roastId: string;
    status: "EXCLUDED" | "NEEDS_REVIEW";
    reasons: readonly string[];
  }[] = [];
  const calibrationEligible = sameProfile.filter((reading) => {
    if (
      reading.technicalAssessment === undefined &&
      reading.sourceClassification === undefined
    )
      return true;
    const eligibility = technicalEligibilityFor(
      "MACHINE_CALIBRATION",
      reading.technicalAssessment ?? null,
      reading.sourceClassification,
    );
    if (eligibility.status === "ELIGIBLE") return true;
    technicalExclusions.push({
      roastId: reading.roastId,
      status: eligibility.status,
      reasons: eligibility.reasons,
    });
    return false;
  });

  const distinctLots = new Set(calibrationEligible.map((r) => r.greenLotId)).size;
  const meetsBar =
    calibrationEligible.length >= MACHINE_DEFAULT_THRESHOLD.roasts &&
    distinctLots >= MACHINE_DEFAULT_THRESHOLD.distinctLots;

  return {
    /**
     * The 6/2 threshold DOES NOT APPLY here. Same-lot evidence can never have
     * two unique coffees — it is one coffee by definition — so requiring two
     * would block adoption exactly where the evidence is strongest.
     *
     * What is offered is ONE ROAST'S reading. Showing 166, 168, 167 and
     * adopting "167" would adopt a value nobody roasted.
     */
    useForThisPlan: {
      available: sameLot.length > 0,
      value: sameLot[0]?.value ?? null,
      options: sameLot,
      technicalReviews: planTechnicalReviews,
      summary:
        sameLot.length === 0
          ? "No reading for this lot on this profile yet."
          : `This lot on this profile: ${sameLot.map((r) => r.value).join(", ")} — batches ${sameLot.map((r) => r.batch).join(", ")}.`,
    },

    reviewForMachineDefault: {
      available: meetsBar,
      // Crossing the threshold makes a BUTTON APPEAR. It writes nothing, ever.
      requiresApproval: true,
      reason: meetsBar
        ? null
        : distinctLots < MACHINE_DEFAULT_THRESHOLD.distinctLots
          ? "A machine default is a claim about the profile, so it needs multiple coffees — this is one coffee."
          : `Needs ${MACHINE_DEFAULT_THRESHOLD.roasts} technically eligible roasts on this profile; there are ${calibrationEligible.length}.`,
      evidenceReviewed: meetsBar
        ? {
            measurement,
            n: calibrationEligible.length,
            distinctLots,
            values: calibrationEligible.map((r) => r.value),
          }
        : null,
      technicalExclusions,
    },
  };
};
