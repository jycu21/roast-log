import { sameProfile } from "./observed-evidence";
import type { TechnicalRoastAssessment } from "../../../entities/roast/technical-assessment";

/**
 * The eight measurements the evidence layer can be asked about.
 *
 * ALL EIGHT ARE IMPLEMENTED. An earlier revision listed eight here and
 * implemented five, which meant the architecture promised a metric the API
 * could not request. Each has a value extractor and a selection policy.
 */
export const MEASUREMENTS = [
  "TURNING_POINT_SECONDS",
  "TURNING_POINT_TEMP_C",
  "DRY_END_SECONDS",
  "DRY_END_TEMP_C",
  "FIRST_CRACK_TEMP_C",
  "DEVELOPMENT_SECONDS",
  "DELTA_BT",
  "WEIGHT_LOSS_PCT",
] as const;

export type MeasurementValue = (typeof MEASUREMENTS)[number];

/** Just enough of a roast to read a measurement off it. */
export interface MeasurableRoast {
  id: string;
  greenLotId: string;
  machineBatchProfileId: string | null;
  cupGoal: string | null;
  turningPointSeconds: number | null;
  turningPointTempC: number | null;
  dryEndSeconds: number | null;
  dryEndTempC: number | null;
  firstCrackSeconds: number | null;
  firstCrackTempC: number | null;
  dropSeconds: number | null;
  dropTempC: number | null;
  greenInGrams: number | null;
  roastedOutGrams: number | null;
  technicalAssessment?: TechnicalRoastAssessment | null;
}

type Extractor = (roast: MeasurableRoast) => number | null;

const raw = (key: keyof MeasurableRoast): Extractor => (r) => (r[key] as number | null) ?? null;

/** Derived, never stored — the API owns derivation. */
const development: Extractor = (r) =>
  r.firstCrackSeconds != null && r.dropSeconds != null && r.dropSeconds > r.firstCrackSeconds
    ? r.dropSeconds - r.firstCrackSeconds
    : null;

const deltaBt: Extractor = (r) =>
  r.firstCrackTempC != null && r.dropTempC != null ? r.dropTempC - r.firstCrackTempC : null;

/**
 * Roasting removes mass. Out heavier than in is a typo, and admitting it would
 * put a negative weight loss into a pool whose whole purpose is to say what
 * normal looks like.
 */
const weightLoss: Extractor = (r) =>
  r.greenInGrams != null &&
  r.roastedOutGrams != null &&
  r.greenInGrams > 0 &&
  r.roastedOutGrams > 0 &&
  r.roastedOutGrams <= r.greenInGrams
    ? ((r.greenInGrams - r.roastedOutGrams) / r.greenInGrams) * 100
    : null;

const EXTRACTORS: Record<MeasurementValue, Extractor> = {
  TURNING_POINT_SECONDS: raw("turningPointSeconds"),
  TURNING_POINT_TEMP_C: raw("turningPointTempC"),
  DRY_END_SECONDS: raw("dryEndSeconds"),
  DRY_END_TEMP_C: raw("dryEndTempC"),
  FIRST_CRACK_TEMP_C: raw("firstCrackTempC"),
  DEVELOPMENT_SECONDS: development,
  DELTA_BT: deltaBt,
  WEIGHT_LOSS_PCT: weightLoss,
};

export const extractorFor = (measurement: MeasurementValue): Extractor =>
  EXTRACTORS[measurement];

export interface MeasurementPolicy {
  /**
   * Whether two roasts must share a cup goal to be comparable.
   *
   * TRUE for the clearly goal-sensitive measurements. FALSE for turning point,
   * which is largely a property of the probe and the mass in the drum —
   * splitting that evidence by goal throws most of it away for nothing.
   */
  cupGoalIsADimension: boolean;
}

export const MEASUREMENT_POLICY: Record<MeasurementValue, MeasurementPolicy> = {
  TURNING_POINT_SECONDS: { cupGoalIsADimension: false },
  TURNING_POINT_TEMP_C: { cupGoalIsADimension: false },
  DRY_END_SECONDS: { cupGoalIsADimension: false },
  DRY_END_TEMP_C: { cupGoalIsADimension: false },
  FIRST_CRACK_TEMP_C: { cupGoalIsADimension: false },
  DEVELOPMENT_SECONDS: { cupGoalIsADimension: true },
  DELTA_BT: { cupGoalIsADimension: true },
  WEIGHT_LOSS_PCT: { cupGoalIsADimension: true },
};

/**
 * Which past roasts count for this measurement.
 *
 * The profile boundary comes from the ONE primitive every policy shares — eight
 * hand-written comparisons would be eight chances to forget that null does not
 * match null.
 */
export const selectComparable = (
  measurement: MeasurementValue,
  target: { id: string; machineBatchProfileId: string | null; cupGoal: string | null },
  candidates: readonly MeasurableRoast[],
): MeasurableRoast[] => {
  const policy = MEASUREMENT_POLICY[measurement];
  const value = extractorFor(measurement);
  return candidates.filter(
    (c) =>
      c.id !== target.id &&
      sameProfile(target, c) &&
      (!policy.cupGoalIsADimension || (c.cupGoal != null && c.cupGoal === target.cupGoal)) &&
      value(c) != null,
  );
};
