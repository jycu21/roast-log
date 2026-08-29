export const SOURCE_CLASSIFICATIONS = [
  "REAL_ARTIFACT",
  "MANUALLY_ATTESTED_REAL",
  "DEMO_FIXTURE",
  "GENERATED_EXAMPLE",
  "UNVERIFIED_HISTORICAL",
] as const;

export type SourceClassification = (typeof SOURCE_CLASSIFICATIONS)[number];

/**
 * The records whose numbers may never become evidence about this machine.
 *
 * ONE SET, TWO QUESTIONS. Machine calibration and copying a past roast's
 * control sequence ask different things of a record, but they ask it of the
 * same list: a demo fixture, a generated example and an unverified import are
 * not observations, and arithmetic performed on them produces a number that
 * looks measured and is not. A second list would drift from this one silently.
 */
const NUMERIC_EVIDENCE_INELIGIBLE_SOURCES = new Set<SourceClassification>([
  "DEMO_FIXTURE",
  "GENERATED_EXAMPLE",
  "UNVERIFIED_HISTORICAL",
]);

export const sourceEligibilityForCalibration = (
  source: SourceClassification,
): { eligible: boolean; reason: string | null } =>
  NUMERIC_EVIDENCE_INELIGIBLE_SOURCES.has(source)
    ? {
        eligible: false,
        reason: `${source} records are not eligible for machine calibration.`,
      }
    : { eligible: true, reason: null };

/**
 * Whether a record's numbers may be borrowed as the starting sequence of a new
 * plan.
 *
 * The same set, worded for the question being asked. An operator choosing a
 * past roast by hand does not change what the record IS — a deliberate human
 * analogy is still not permission to run a generated example through a drum.
 */
export const sourceEligibilityForNumericBasis = (
  source: SourceClassification,
): { eligible: boolean; reason: string | null } =>
  NUMERIC_EVIDENCE_INELIGIBLE_SOURCES.has(source)
    ? {
        eligible: false,
        reason: `${source} records cannot be used as a numeric starting point.`,
      }
    : { eligible: true, reason: null };
