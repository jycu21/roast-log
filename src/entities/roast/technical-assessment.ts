import type { RoastEventValue } from "./step-trigger";

export const TECHNICAL_ASSESSMENT_STATES = [
  "NOT_ASSESSED",
  "PARTIAL",
  "COMPLETE",
] as const;
export type TechnicalAssessmentState = (typeof TECHNICAL_ASSESSMENT_STATES)[number];

export const MECHANICAL_VALIDITY_STATES = [
  "UNKNOWN",
  "RECONSTRUCTABLE",
  "NOT_RECONSTRUCTABLE",
] as const;
export type MechanicalValidityState = (typeof MECHANICAL_VALIDITY_STATES)[number];

export const CORRECTION_RECORD_STATES = [
  "NOT_RECORDED",
  "CONFIRMED_NONE",
  "RECORDED",
] as const;
export type CorrectionRecordState = (typeof CORRECTION_RECORD_STATES)[number];

export interface MechanicalValidityAssessment {
  state: MechanicalValidityState;
  reachedDrop: boolean | null;
  corrections: CorrectionRecordState;
  /** null = not assessed; [] = assessed and no required event is missing. */
  missingRequiredEvents: readonly RoastEventValue[] | null;
  reasons: readonly string[];
}

export const EXECUTION_VALIDITY_STATES = [
  "UNKNOWN",
  "NO_CONCERN_RECORDED",
  "CONCERN_RECORDED",
] as const;
export type RoastExecutionValidityState = (typeof EXECUTION_VALIDITY_STATES)[number];

export interface RoastExecutionValidityAssessment {
  state: RoastExecutionValidityState;
  reasons: readonly string[];
}

export const TECHNICAL_DEFECT_TYPES = [
  "SCORCHING",
  "TIPPING",
  "STALLED_EXECUTION",
  "OTHER",
] as const;
export type TechnicalDefectType = (typeof TECHNICAL_DEFECT_TYPES)[number];

/** An explicit observation. No timing miss is converted into one. */
export interface TechnicalDefectObservation {
  type: TechnicalDefectType;
  observed: boolean;
  note: string | null;
}

export interface ObservedPhaseMeasurement {
  event: RoastEventValue;
  seconds: number | null;
  temperatureC: number | null;
  sensorId: string | null;
}

/** Roast colour is persisted as its own device/sample-aware measurement. */
export interface MeasuredTechnicalOutcomes {
  weightLossPct: number | null;
  phaseEvents: readonly ObservedPhaseMeasurement[];
}

/**
 * Structured technical observations, never a universal coffee score.
 *
 * `observedDefects: null` means nobody assessed defects. `[]` means the
 * assessment was made and no listed defect was observed. A plan target miss is
 * deliberately absent from this type: different from plan is not synonymous
 * with bad roast.
 */
export interface TechnicalRoastAssessment {
  assessmentState: TechnicalAssessmentState;
  mechanicalValidity: MechanicalValidityAssessment;
  roastExecutionValidity: RoastExecutionValidityAssessment;
  observedDefects: readonly TechnicalDefectObservation[] | null;
  measuredOutcomes: MeasuredTechnicalOutcomes;
  assessedAt: string | null;
}

export const emptyTechnicalAssessment = (): TechnicalRoastAssessment => ({
  assessmentState: "NOT_ASSESSED",
  mechanicalValidity: {
    state: "UNKNOWN",
    reachedDrop: null,
    corrections: "NOT_RECORDED",
    missingRequiredEvents: null,
    reasons: [],
  },
  roastExecutionValidity: { state: "UNKNOWN", reasons: [] },
  observedDefects: null,
  measuredOutcomes: {
    weightLossPct: null,
    phaseEvents: [],
  },
  assessedAt: null,
});

/** Compatibility mapping for the existing hand-set CLEAN/STALLED control. */
export const technicalAssessmentFromExecution = (
  execution: "CLEAN" | "STALLED",
  reachedDrop: boolean | null,
  assessedAt: string,
): TechnicalRoastAssessment => ({
  ...emptyTechnicalAssessment(),
  assessmentState: "PARTIAL",
  mechanicalValidity: {
    state: "UNKNOWN",
    reachedDrop,
    corrections: "NOT_RECORDED",
    missingRequiredEvents: null,
    reasons: [],
  },
  roastExecutionValidity: execution === "STALLED"
    ? { state: "CONCERN_RECORDED", reasons: ["The roaster marked a stalled execution concern."] }
    : { state: "NO_CONCERN_RECORDED", reasons: [] },
  // CLEAN only answers the existing stall question. It must not claim that
  // scorching, tipping and every future defect were assessed and absent.
  observedDefects: execution === "STALLED"
    ? [{ type: "STALLED_EXECUTION", observed: true, note: null }]
    : null,
  assessedAt,
});
