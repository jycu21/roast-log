import { extractorFor, selectComparable, type MeasurableRoast } from "./measurements";
import { technicalEligibilityFor } from "../../../entities/roast/evidence-eligibility";

/**
 * What this profile's own roasts lost, and nothing more.
 *
 * WEIGHT LOSS IS NEVER FLAGGED, BANDED OR COLOURED. An earlier draft invented
 * five bands for it — CLARITY 11.5-13, MILK 13.5-15 and so on — inside a plan
 * whose entire subject was not inventing numbers. They were withdrawn.
 *
 * It is an outcome of the whole roast rather than a target anyone set, so a
 * verdict on it would be a judgement the system has not earned. What it can
 * honestly do is show what actually happened on this profile and say what is
 * known to move it.
 */
export interface WeightLossEvidence {
  n: number;
  /** Ten roasts of one Sumatra is one coffee, not ten data points. */
  uniqueCoffeeCount: number;
  values: readonly number[];
  median: number | null;
  summary: string;
  caveat: string;
  /** Informational; values remain visible until an approved rule says otherwise. */
  technicalReviews: readonly {
    roastId: string;
    status: "EXCLUDED" | "NEEDS_REVIEW";
    reasons: readonly string[];
  }[];
}

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export const weightLossEvidence = (
  target: { id: string; machineBatchProfileId: string | null; cupGoal: string | null },
  candidates: readonly MeasurableRoast[],
): WeightLossEvidence => {
  const comparable = selectComparable("WEIGHT_LOSS_PCT", target, candidates);
  const read = extractorFor("WEIGHT_LOSS_PCT");
  const values = comparable.map((r) => read(r)!).sort((a, b) => a - b);

  return {
    n: comparable.length,
    uniqueCoffeeCount: new Set(comparable.map((r) => r.greenLotId)).size,
    values,
    median: median(values),
    summary:
      comparable.length === 0
        ? "No comparable roasts on this batch profile yet."
        : `${comparable.length} roast${comparable.length === 1 ? "" : "s"} on this batch profile.`,
    // Stated, not acted on. Wetter green loses more mass at the same roast
    // degree, which is exactly why weight loss is read beside a colour
    // measurement rather than on its own.
    caveat:
      "Weight loss moves with green moisture as well as roast degree — read it beside a colour measurement, not alone.",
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
};
