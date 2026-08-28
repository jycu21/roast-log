export const SOURCE_CLASSIFICATIONS = [
  "REAL_ARTIFACT",
  "MANUALLY_ATTESTED_REAL",
  "DEMO_FIXTURE",
  "GENERATED_EXAMPLE",
  "UNVERIFIED_HISTORICAL",
] as const;

export type SourceClassification = (typeof SOURCE_CLASSIFICATIONS)[number];

const CALIBRATION_INELIGIBLE_SOURCES = new Set<SourceClassification>([
  "DEMO_FIXTURE",
  "GENERATED_EXAMPLE",
  "UNVERIFIED_HISTORICAL",
]);

export const sourceEligibilityForCalibration = (
  source: SourceClassification,
): { eligible: boolean; reason: string | null } =>
  CALIBRATION_INELIGIBLE_SOURCES.has(source)
    ? {
        eligible: false,
        reason: `${source} records are not eligible for machine calibration.`,
      }
    : { eligible: true, reason: null };
