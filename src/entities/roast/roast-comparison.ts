/**
 * A controlled comparison between two roasts.
 *
 * IT HOLDS REFERENCES, NOT FACTS. First crack, drop, DTR, weight loss, colour,
 * the sensory axes and every plan value stay owned by the records that measured
 * them — copying any of them here would create a second, forkable version of a
 * number that already has one home (§6).
 *
 * What it does own is the part of a comparison that exists nowhere else: how
 * the two were evaluated, whether the taster knew which was which, when it
 * happened, and what the human concluded.
 *
 * There is deliberately NO SCORE, no winner field the system fills in, and no
 * consequence. Saving one promotes nothing, calibrates nothing and changes no
 * future plan.
 */

export const EVALUATION_METHODS = [
  "CUPPING",
  "BREWED",
  "ESPRESSO",
  "OTHER",
] as const;
export type EvaluationMethod = (typeof EVALUATION_METHODS)[number];

/** Whether the taster knew which cup was which. It changes what the result means. */
export const COMPARISON_BLINDING = ["BLIND", "KNOWN"] as const;
export type ComparisonBlinding = (typeof COMPARISON_BLINDING)[number];

/**
 * What the taster concluded. A HUMAN judgement, recorded verbatim.
 *
 * "No difference" is a real finding and is kept distinct from "inconclusive",
 * which says the comparison could not answer the question at all.
 */
export const COMPARISON_RESULTS = [
  "PREFERRED_A",
  "PREFERRED_B",
  "NO_DIFFERENCE",
  "INCONCLUSIVE",
] as const;
export type ComparisonResult = (typeof COMPARISON_RESULTS)[number];

export interface RoastComparison {
  id: string;
  roastAId: string;
  roastBId: string;
  evaluationMethod: EvaluationMethod;
  blindVsKnown: ComparisonBlinding;
  evaluatedAt: string;
  result: ComparisonResult;
  note: string | null;
  createdAt: string;
}

/**
 * How long a roast had rested when it was evaluated.
 *
 * DERIVED, NEVER STORED. The roast date and the evaluation date are both
 * already recorded, so a `restDays` column would be a third copy of a fact the
 * other two determine — and the copy is the one that goes stale when either
 * date is corrected (§6).
 *
 * Null when either date is unreadable, or when the evaluation predates the
 * roast: that is a data problem to look at, not a negative rest age to render.
 */
export const restDaysBetween = (
  roastDate: string,
  evaluatedAt: string,
): number | null => {
  const roasted = Date.parse(roastDate);
  const evaluated = Date.parse(evaluatedAt);
  if (!Number.isFinite(roasted) || !Number.isFinite(evaluated)) return null;
  const days = Math.floor((evaluated - roasted) / (24 * 60 * 60 * 1000));
  return days < 0 ? null : days;
};
