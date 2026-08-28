import type { TechnicalRoastAssessment } from "./technical-assessment";
import {
  sourceEligibilityForCalibration,
  type SourceClassification,
} from "./source-classification";

export const EVIDENCE_USE_CASES = [
  "NARRATIVE_HISTORY",
  "DESCRIPTIVE_SENSORY",
  "SAME_LOT_COPY",
  "HISTORY_CORRECTION",
  "MEASUREMENT_LEARNING",
  "MACHINE_CALIBRATION",
] as const;
export type EvidenceUseCase = (typeof EVIDENCE_USE_CASES)[number];

export type EvidenceEligibility =
  | { status: "ELIGIBLE"; reasons: readonly string[] }
  | { status: "EXCLUDED"; reasons: readonly string[] }
  | { status: "NEEDS_REVIEW"; reasons: readonly string[] };

/**
 * Technical eligibility per use case. It intentionally defines no roast
 * thresholds and no sensory shortcuts.
 *
 * An observed defect with no approved disqualifying rule is NEEDS_REVIEW, not
 * automatically good or bad. Narrative and descriptive history remain visible
 * regardless. Preference and cup-goal fit are not inputs, so liking a roast or
 * missing its target cannot confer or remove technical validity.
 */
export const technicalEligibilityFor = (
  useCase: EvidenceUseCase,
  assessment: TechnicalRoastAssessment | null,
  sourceClassification?: SourceClassification,
): EvidenceEligibility => {
  if (useCase === "NARRATIVE_HISTORY" || useCase === "DESCRIPTIVE_SENSORY")
    return { status: "ELIGIBLE", reasons: [] };

  if (useCase === "MACHINE_CALIBRATION" && sourceClassification) {
    const source = sourceEligibilityForCalibration(sourceClassification);
    if (!source.eligible)
      return { status: "EXCLUDED", reasons: [source.reason!] };
  }

  if (assessment == null || assessment.assessmentState === "NOT_ASSESSED")
    return {
      status: "NEEDS_REVIEW",
      reasons: ["Technical quality has not been assessed for this use case."],
    };

  if (assessment.mechanicalValidity.state === "NOT_RECONSTRUCTABLE")
    return {
      status: "EXCLUDED",
      reasons: assessment.mechanicalValidity.reasons.length > 0
        ? assessment.mechanicalValidity.reasons
        : ["Execution is not mechanically reconstructable."],
    };

  if (assessment.mechanicalValidity.reachedDrop === false)
    return { status: "EXCLUDED", reasons: ["The roast did not reach drop."] };

  if (assessment.mechanicalValidity.state === "UNKNOWN")
    return {
      status: "NEEDS_REVIEW",
      reasons: ["Mechanical reconstructability has not been established."],
    };

  if (assessment.mechanicalValidity.corrections === "NOT_RECORDED")
    return {
      status: "NEEDS_REVIEW",
      reasons: ["Corrections were not recorded sufficiently to reconstruct execution."],
    };

  const missingEvents = assessment.mechanicalValidity.missingRequiredEvents;
  if (missingEvents != null && missingEvents.length > 0)
    return {
      status: "NEEDS_REVIEW",
      reasons: [`Required events were not observed: ${missingEvents.join(", ")}.`],
    };

  if (assessment.roastExecutionValidity.state === "CONCERN_RECORDED")
    return {
      status: "NEEDS_REVIEW",
      reasons: assessment.roastExecutionValidity.reasons.length > 0
        ? assessment.roastExecutionValidity.reasons
        : ["A roast-execution concern was recorded."],
    };

  const observed = assessment.observedDefects?.filter((defect) => defect.observed) ?? [];
  if (observed.length > 0)
    return {
      status: "NEEDS_REVIEW",
      reasons: observed.map((defect) =>
        defect.note ? `${defect.type}: ${defect.note}` : `${defect.type} was observed.`,
      ),
    };

  if (useCase === "MACHINE_CALIBRATION" && assessment.assessmentState !== "COMPLETE")
    return {
      status: "NEEDS_REVIEW",
      reasons: ["Machine calibration requires a complete technical assessment."],
    };

  return { status: "ELIGIBLE", reasons: [] };
};
