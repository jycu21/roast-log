import {
  describeTarget,
  valueAt,
  write,
  type CalibrationTarget,
  type MachineBatchProfile,
  type Range,
} from "./batch-profile";
import type { NumberSourceValue } from "./number-source";

/**
 * What the roaster was shown at the moment they approved.
 *
 * Stored with the change, because the interesting question years later is not
 * "what is this number" but "why did this become a machine default".
 */
export interface EvidenceReview {
  measurement: string;
  n: number;
  distinctLots: number;
  values: readonly number[];
}

/**
 * The CLAIM that was approved, not merely its result.
 *
 * `target` and `targetPath` both appear: the first so the record can be
 * replayed or checked mechanically, the second so it stays readable once
 * targets point deep into sequences and patches. `previousValue` and
 * `previousSource` record what was displaced — without them the record cannot
 * say whether an approval changed anything at all.
 */
export interface CalibrationRecord {
  profileId: string;
  fromRevision: number;
  toRevision: number;
  target: CalibrationTarget;
  targetPath: string;
  previousValue: number | Range | null;
  previousSource: NumberSourceValue;
  approvedValue: number | Range;
  approvedSource: Extract<NumberSourceValue, "MACHINE_DEFAULT">;
  evidenceReviewed: EvidenceReview;
  approvedByUserAt: string;
}

export interface ApproveCalibrationInput {
  /** Optimistic. An approval against a profile that has moved is rejected. */
  revision: number;
  target: CalibrationTarget;
  proposedValue: number | Range;
  evidenceReviewed: EvidenceReview;
  approvedByUserAt: string;
}

/**
 * The ONLY path to MACHINE_DEFAULT.
 *
 * Reaching an evidence threshold exposes the review and writes nothing —
 * approval is a person, every time. A stale revision is rejected rather than
 * silently overwriting, because two people looking at the same review may have
 * been looking at two different profiles.
 */
export const approveCalibration = (
  profile: MachineBatchProfile,
  input: ApproveCalibrationInput,
): { profile: MachineBatchProfile; record: CalibrationRecord } => {
  if (input.revision !== profile.revision)
    throw new Error(
      `profile ${profile.id} is at revision ${profile.revision}, not ${input.revision} — reload the review`,
    );

  const previous = valueAt(profile, input.target);
  const next = write(profile, input.target, input.proposedValue, "MACHINE_DEFAULT");

  return {
    profile: next,
    record: {
      profileId: profile.id,
      fromRevision: profile.revision,
      toRevision: next.revision,
      target: input.target,
      targetPath: describeTarget(input.target),
      previousValue: previous.value,
      previousSource: previous.source,
      approvedValue: input.proposedValue,
      approvedSource: "MACHINE_DEFAULT",
      evidenceReviewed: input.evidenceReviewed,
      approvedByUserAt: input.approvedByUserAt,
    },
  };
};

/**
 * An ordinary profile edit. Always ADJUSTED.
 *
 * The source is not a parameter a caller may choose. "Machine default" is a
 * claim about the machine, and if this accepted it, the protection above would
 * be one argument away from being bypassed.
 */
export const updateProfileValue = (
  profile: MachineBatchProfile,
  target: CalibrationTarget,
  value: number | Range,
  source?: never,
): MachineBatchProfile => {
  if (source !== undefined)
    throw new Error(
      "a profile edit cannot choose its own source — only approveCalibration writes MACHINE_DEFAULT",
    );
  return write(profile, target, value, "ADJUSTED");
};

/**
 * Persist a profile as data, keeping the RELATIONSHIPS intact.
 *
 * What must survive: a phase fraction stays 0.45 rather than becoming the
 * 177.6 °C it currently resolves to; a sensor window stays 135–140 rather than
 * collapsing to its average; an event offset stays "+20 s after first crack"
 * rather than becoming an absolute time. Storing the resolved values instead
 * would detach the profile from its own baselines, and calibrating dry end would
 * then change nothing.
 *
 * Empty structures are preserved, never normalised to null. STANDARD early
 * energy is `{ setpointOverrides: [], triggerOverrides: [] }` — a DEFINITION
 * saying "no difference from base". `null` would read as "nobody configured
 * this", which is the same distinction corrections draw between [] and null.
 */
export const serializeProfile = (profile: MachineBatchProfile): string =>
  JSON.stringify(profile);

export const deserializeProfile = (raw: string): MachineBatchProfile => {
  const parsed = JSON.parse(raw) as MachineBatchProfile & {
    batchPrior?: MachineBatchProfile["batchPrior"];
  };
  // Profiles persisted before versioned priors are legacy materialisations,
  // not malformed profiles and not invitations to regenerate a prior.
  return { ...parsed, batchPrior: parsed.batchPrior ?? null };
};
