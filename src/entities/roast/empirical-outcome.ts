import type { RoastCorrection } from "./control-sequence";
import type { RoastExecutionValue } from "./execution";
import type {
  DescriptiveSensoryResult,
  SensoryPreferenceAssessment,
} from "./sensory-outcome";
import type { SourceClassification } from "./source-classification";
import type { TechnicalRoastAssessment } from "./technical-assessment";

export const WORK_ITEM_KINDS = [
  "ATTACH_CURVE_SCREENSHOT",
  "MEASURE_ROAST_COLOUR",
  "TASTE_ROAST",
  "CONTROLLED_COMPARISON",
  "CONCLUDE_EXPERIMENT",
  "REVIEW_HISTORICAL_SOURCE_STATUS",
] as const;
export type DeferredWorkItemKind = (typeof WORK_ITEM_KINDS)[number];

export const WORK_ITEM_STATUSES = [
  "PENDING",
  "COMPLETED",
  "DISMISSED",
] as const;
export type DeferredWorkItemStatus = (typeof WORK_ITEM_STATUSES)[number];

export interface DeferredWorkItem {
  id: string;
  kind: DeferredWorkItemKind;
  status: DeferredWorkItemStatus;
  createdAt: string;
  actionableAt: string | null;
  completedAt: string | null;
  roastId: string | null;
  lotId: string | null;
  experimentId: string | null;
  note: string | null;
}

export const ROAST_COLOUR_SAMPLE_FORMS = ["WHOLE_BEAN", "GROUND"] as const;
export type RoastColourSampleForm = (typeof ROAST_COLOUR_SAMPLE_FORMS)[number];

export interface RoastColourMeasurement {
  id: string;
  roastId: string;
  value: number;
  /** Named scale, without assuming a particular manufacturer. */
  scale: string;
  device: string | null;
  sampleForm: RoastColourSampleForm;
  measuredAt: string;
  sourceClassification: SourceClassification;
}

export const EXPERIMENT_CONCLUSIONS = [
  "SUPPORTS",
  "CONTRADICTS",
  "INCONCLUSIVE",
] as const;
export type ExperimentConclusion = (typeof EXPERIMENT_CONCLUSIONS)[number];

export const EXPERIMENT_STATUSES = [
  "PENDING_CONCLUSION",
  "CONCLUDED",
] as const;
export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];

export interface RoastExperiment {
  id: string;
  hypothesis: string;
  baselineRoastId: string;
  intendedChange: string;
  roastId: string | null;
  status: ExperimentStatus;
  conclusion: ExperimentConclusion | null;
  conclusionNote: string | null;
  createdAt: string;
  concludedAt: string | null;
  sourceClassification: SourceClassification;
}

export const ATTACHMENT_KINDS = [
  "CURVE_SCREENSHOT",
  "ROAST_IMAGE",
  "OTHER",
] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

/**
 * Immutable artifact metadata. No interpreted curve or telemetry fields.
 *
 * `fileName` is what the roaster's file was CALLED. It is metadata and nothing
 * else — never a path, never part of one. Where the bytes actually live is
 * `storageKey`, which the application generates and owns, so a file called
 * `../../etc/passwd` is just an awkward label.
 *
 * `storageKey` is null for historical rows imported before bytes were stored.
 * That is an honest "we have the note, not the artifact", and is a different
 * fact from an upload that failed.
 */
export interface RoastAttachment {
  id: string;
  roastId: string;
  kind: AttachmentKind;
  fileName: string;
  mediaType: string;
  byteSize: number;
  contentHash: string | null;
  createdAt: string;
  importedAt: string | null;
  sourceClassification: SourceClassification;
  /** Internal artifact locator. Never a client-supplied path, never shown. */
  storageKey: string | null;
}

/**
 * A record of somebody deciding what a roast's evidence actually is.
 *
 * Reclassification is a CLAIM A HUMAN MAKES, so it keeps its own history: what
 * it was, what it became, and when. Without that, "confirmed real" is a value
 * with no provenance — which is the exact problem source classification exists
 * to solve.
 *
 * It says nothing about how any individual timestamp was captured. "This roast
 * happened" and "somebody watched this crack" are different claims, and an
 * attestation only ever makes the first one.
 */
export interface RoastSourceAttestation {
  id: string;
  roastId: string;
  previousClassification: SourceClassification;
  newClassification: SourceClassification;
  changedAt: string;
  note: string | null;
}

/**
 * The three empirical axes remain siblings. There is deliberately no score,
 * total, rank, quality, or blended outcome field in this persisted record.
 */
export interface PersistedRoastEmpiricalOutcome {
  roastId: string;
  sourceClassification: SourceClassification;
  execution: RoastExecutionValue | null;
  corrections: readonly RoastCorrection[];
  technical: TechnicalRoastAssessment | null;
  descriptive: DescriptiveSensoryResult | null;
  preference: SensoryPreferenceAssessment | null;
}
