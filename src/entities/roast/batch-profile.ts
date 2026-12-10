import type { ChargeTarget, Machine } from "./machine";
import { sourced, type NumberSourceValue, type Sourced } from "./number-source";
import type { Range, RoastEventValue, StepTrigger } from "./step-trigger";
import type { BatchPriorProfileState } from "./batch-prior-metadata";

export type { Range } from "./step-trigger";

/**
 * A first-roast decision. NOT a measured property of the coffee.
 * The heuristic returns one of these; the profile turns it into numbers.
 */
export const BIASES = ["GENTLER", "STANDARD", "STRONGER"] as const;
export type BiasValue = (typeof BIASES)[number];

/** Display text. The enum never reaches the screen. */
export const BIAS_LABEL: Record<BiasValue, string> = {
  GENTLER: "Gentler",
  STANDARD: "Standard",
  STRONGER: "Stronger",
};

/**
 * The source belongs to the NUMBER, not to the sequence.
 *
 * A profile's sequence is machine memory and is edited one value at a time.
 * With one label on the container, changing a single setpoint from evidence
 * leaves only two moves and both lie: ADJUSTED claims the untouched values were
 * adjusted too, STARTING_GUESS hides that anything changed at all.
 *
 * Calibration is the sharper case. Approving one well-evidenced heater
 * transition would otherwise promote all seventeen steps to MACHINE_DEFAULT,
 * most of them still authored guesses — routing straight around the protection
 * that exists to stop unearned machine defaults appearing.
 */
export interface ProfileControlSetpoint {
  channelId: string;
  value: Sourced<number>;
}

export interface ProfileControlStep {
  stepId: string;
  /** What the run sheet prints. Display only — corrections address stepId. */
  stage: string;
  /**
   * WHAT MAKES THIS STEP HAPPEN. Structured, and stored here rather than
   * implied by display code, so a saved plan says what it meant without
   * consulting a run sheet that may since have been rewritten.
   */
  trigger: StepTrigger;
  setpoints: readonly ProfileControlSetpoint[];
}

export type ProfileControlSequence = readonly ProfileControlStep[];

/**
 * A PATCH onto baseSequence, not an alternate sequence.
 *
 * Three full sequences would be identical from the Maillard phase onward, so
 * every later edit would have to be made three times — and the first time
 * someone made it twice, the profile would encode a difference between biases
 * nobody intended and nobody could see. A patch cannot drift from its base,
 * because it IS the difference.
 *
 * It may override values. It may NOT add or remove steps: a bias changes how
 * the machine is driven through the roast, not what the steps of the roast are.
 */
export interface SequencePatch {
  setpointOverrides: readonly {
    stepId: string;
    channelId: string;
    value: Sourced<number>;
  }[];
  triggerOverrides: readonly {
    stepId: string;
    trigger: StepTrigger;
  }[];
}

/**
 * One machine's configuration at one nominal batch size.
 *
 * `id` is THE numeric-evidence key for the whole app. Profile identity is
 * recorded on the plan and never re-derived from greenInGrams — 598 g is a
 * scale reading, not an intention, and no arithmetic recovers one from the
 * other.
 *
 * Every value is a Sourced<T>: a profile routinely holds a calibrated dry end
 * beside an unconfirmed charge, and calibration promotes one number at a time.
 */
export interface MachineBatchProfile {
  id: string;
  machineId: string;
  nominalBatchSizeG: number;
  /** Bumped on every calibration write, so a stale write is rejected. */
  revision: number;
  /** Null for legacy profiles materialised before versioned batch priors. */
  batchPrior: BatchPriorProfileState | null;

  charge: Record<BiasValue, Sourced<ChargeTarget>>;
  baseSequence: ProfileControlSequence;
  earlyEnergy: Record<BiasValue, SequencePatch>;

  dryingSeconds: Sourced<Range>;
  maillardSeconds: Sourced<Range>;
  developmentSeconds: Sourced<Range>;
  /** Base that a cup goal's deltaBtOffsetC composes onto. Not optional. */
  deltaBtC: Sourced<Range>;

  turningPointSeconds: Sourced<number>;
  turningPointTempC: Sourced<number>;
  dryEndTempC: Sourced<number>;
  firstCrackTempC: Sourced<number>;

  /**
   * Overrides the machine's default. NULL means INHERIT — a profile cannot opt
   * out while its machine opts in. No such case exists yet.
   */
  firstRoastHeuristicId: string | null;
}

/**
 * A configured profile by id, or null.
 *
 * The authored profiles are pure constants, so the client may resolve one
 * without a round trip. It may NOT construct one from a batch size.
 */
export const profileById = (
  machine: Machine,
  id: string | null | undefined,
): MachineBatchProfile | null =>
  id == null ? null : (authoredStartingProfiles(machine).find((p) => p.id === id) ?? null);

export const stepOf = (
  profile: MachineBatchProfile,
  stepId: string,
): ProfileControlStep => {
  const step = profile.baseSequence.find((s) => s.stepId === stepId);
  if (!step) throw new Error(`profile ${profile.id} has no step "${stepId}"`);
  return step;
};

export const setpointOf = (
  profile: MachineBatchProfile,
  stepId: string,
  channelId: string,
): Sourced<number> => {
  const setpoint = stepOf(profile, stepId).setpoints.find(
    (sp) => sp.channelId === channelId,
  );
  if (!setpoint)
    throw new Error(`step "${stepId}" does not set channel "${channelId}"`);
  return setpoint.value;
};

/** Profile fields holding a single number. */
export const PROFILE_SCALAR_FIELDS = [
  "turningPointSeconds",
  "turningPointTempC",
  "dryEndTempC",
  "firstCrackTempC",
] as const;

/** Profile fields holding a range. */
export const PROFILE_RANGE_FIELDS = [
  "dryingSeconds",
  "maillardSeconds",
  "developmentSeconds",
  "deltaBtC",
] as const;

export type ProfileNumericField =
  | (typeof PROFILE_SCALAR_FIELDS)[number]
  | (typeof PROFILE_RANGE_FIELDS)[number];

/**
 * Addresses exactly ONE number in a profile.
 *
 * A step id and a channel id are NOT a complete address. After early energy
 * became a patch, `s6 / heater` names two different numbers:
 *
 *   baseSequence          s6 heater  95
 *   earlyEnergy.STRONGER  s6 heater  100
 *
 * Those are different calibration claims — one about the machine's standard
 * sequence, one about the STRONGER deviation from it — and approving "s6 heater
 * = machine default" without saying which would write to whichever the code
 * happened to look at first.
 *
 * Every kind here can change what a FUTURE plan resolves to, which is why every
 * one of them bumps the profile revision.
 */
export type CalibrationTarget =
  | { kind: "PROFILE_FIELD"; field: ProfileNumericField }
  | { kind: "CHARGE"; bias: BiasValue }
  | { kind: "BASE_SETPOINT"; stepId: string; channelId: string }
  | { kind: "EARLY_ENERGY_SETPOINT"; bias: BiasValue; stepId: string; channelId: string }
  /** The one numeric leaf of a step's trigger — each kind has exactly one. */
  | { kind: "BASE_TRIGGER_VALUE"; stepId: string };

/** Where a target points, for error messages and audit lines. */
export const describeTarget = (t: CalibrationTarget): string => {
  switch (t.kind) {
    case "PROFILE_FIELD":
      return t.field;
    case "CHARGE":
      return `${t.bias} charge`;
    case "BASE_SETPOINT":
      return `base sequence · ${t.stepId} · ${t.channelId}`;
    case "EARLY_ENERGY_SETPOINT":
      return `${t.bias} early energy · ${t.stepId} · ${t.channelId}`;
    case "BASE_TRIGGER_VALUE":
      return `base sequence · ${t.stepId} · trigger`;
  }
};

/** The numeric leaf of a trigger. Each kind has exactly one. */
const triggerLeaf = (trigger: StepTrigger): Sourced<number> | Sourced<Range> | null => {
  switch (trigger.kind) {
    case "TIME": return trigger.atSeconds;
    case "TIME_WINDOW": return trigger.seconds;
    case "SENSOR_VALUE": return trigger.value;
    case "SENSOR_WINDOW": return trigger.range;
    case "ROAST_EVENT": return trigger.afterSeconds ?? null;
    case "PHASE_FRACTION": return trigger.fraction;
    case "MANUAL_CUE": return null;
  }
};

const withTriggerLeaf = (
  trigger: StepTrigger,
  value: number | Range,
  source: NumberSourceValue,
): StepTrigger => {
  const put = sourced(value as never, source);
  switch (trigger.kind) {
    case "TIME": return { ...trigger, atSeconds: put as Sourced<number> };
    case "TIME_WINDOW": return { ...trigger, seconds: put as Sourced<Range> };
    case "SENSOR_VALUE": return { ...trigger, value: put as Sourced<number> };
    case "SENSOR_WINDOW": return { ...trigger, range: put as Sourced<Range> };
    case "ROAST_EVENT": return { ...trigger, afterSeconds: put as Sourced<number> };
    case "PHASE_FRACTION": return { ...trigger, fraction: put as Sourced<number> };
    case "MANUAL_CUE":
      throw new Error("a manual cue has no number to calibrate");
  }
};

const mapStep = (
  profile: MachineBatchProfile,
  stepId: string,
  fn: (step: ProfileControlStep) => ProfileControlStep,
): ProfileControlSequence => {
  stepOf(profile, stepId); // throws if the step is gone
  return profile.baseSequence.map((step) => (step.stepId === stepId ? fn(step) : step));
};

/**
 * Replace exactly one number, relabelling exactly that number, and bump the
 * revision so a write against a stale profile loses.
 *
 * The narrowness is the point. Six roasts supporting "heat 95 at s5" say
 * nothing whatever about "air 35 at s2", and a wider write would manufacture
 * machine defaults nobody reviewed.
 *
 * EVERY branch bumps the revision, because every one of them can change what a
 * future plan resolves to. A branch that did not would let two materially
 * different configurations both call themselves revision 4.
 */
export const write = (
  profile: MachineBatchProfile,
  target: CalibrationTarget,
  value: number | Range,
  source: NumberSourceValue,
): MachineBatchProfile => {
  const bumped = { ...profile, revision: profile.revision + 1 };

  switch (target.kind) {
    case "PROFILE_FIELD":
      valueAt(profile, target); // throws if the field is unknown
      return { ...bumped, [target.field]: sourced(value as never, source) };

    case "CHARGE": {
      const current = profile.charge[target.bias].value;
      if (!current) throw new Error(`no ${target.bias} charge target`);
      return {
        ...bumped,
        charge: {
          ...profile.charge,
          [target.bias]: sourced({ ...current, value: value as number }, source),
        },
      };
    }

    case "BASE_SETPOINT": {
      setpointOf(profile, target.stepId, target.channelId); // throws if wrong
      return {
        ...bumped,
        baseSequence: mapStep(profile, target.stepId, (step) => ({
          ...step,
          setpoints: step.setpoints.map((sp) =>
            sp.channelId === target.channelId
              ? { ...sp, value: sourced(value as number, source) }
              : sp,
          ),
        })),
      };
    }

    case "BASE_TRIGGER_VALUE":
      return {
        ...bumped,
        baseSequence: mapStep(profile, target.stepId, (step) => ({
          ...step,
          trigger: withTriggerLeaf(step.trigger, value, source),
        })),
      };

    case "EARLY_ENERGY_SETPOINT": {
      const patch = profile.earlyEnergy[target.bias];
      const exists = patch.setpointOverrides.some(
        (o) => o.stepId === target.stepId && o.channelId === target.channelId,
      );
      if (!exists)
        throw new Error(
          `${target.bias} early energy does not override ${target.stepId} · ${target.channelId}`,
        );
      return {
        ...bumped,
        earlyEnergy: {
          ...profile.earlyEnergy,
          [target.bias]: {
            ...patch,
            setpointOverrides: patch.setpointOverrides.map((o) =>
              o.stepId === target.stepId && o.channelId === target.channelId
                ? { ...o, value: sourced(value as number, source) }
                : o,
            ),
          },
        },
      };
    }
  }
};

/**
 * Promote one number. Only this path may write MACHINE_DEFAULT — a claim about
 * the machine must not be assertable by an ordinary profile edit.
 */
export const calibrate = (
  profile: MachineBatchProfile,
  target: CalibrationTarget,
  value: number | Range,
  source: Extract<NumberSourceValue, "MACHINE_DEFAULT" | "MEASURED">,
): MachineBatchProfile => write(profile, target, value, source);

/** A hand-typed value is an adjustment, never a machine default. */
export const adjust = (
  profile: MachineBatchProfile,
  target: CalibrationTarget,
  value: number | Range,
): MachineBatchProfile => write(profile, target, value, "ADJUSTED");

/** Reads the number a target addresses, from whichever container owns it. */
export const valueAt = (
  profile: MachineBatchProfile,
  target: CalibrationTarget,
): Sourced<number> | Sourced<Range> => {
  switch (target.kind) {
    case "PROFILE_FIELD": {
      const found = profile[target.field];
      if (!found) throw new Error(`no profile field "${target.field}"`);
      return found;
    }
    case "CHARGE": {
      const charge = profile.charge[target.bias].value;
      return sourced(charge ? charge.value : null, profile.charge[target.bias].source);
    }
    case "BASE_SETPOINT":
      return setpointOf(profile, target.stepId, target.channelId);
    case "BASE_TRIGGER_VALUE": {
      const leaf = triggerLeaf(stepOf(profile, target.stepId).trigger);
      if (!leaf) throw new Error(`step "${target.stepId}" has no number to calibrate`);
      return leaf;
    }
    case "EARLY_ENERGY_SETPOINT": {
      const found = profile.earlyEnergy[target.bias].setpointOverrides.find(
        (o) => o.stepId === target.stepId && o.channelId === target.channelId,
      );
      if (!found) throw new Error(`nothing at ${describeTarget(target)}`);
      return found.value;
    }
  }
};

const guess = <T>(value: T | null): Sourced<T> => sourced(value, "STARTING_GUESS");

/**
 * The seventeen authored stages, transcribed from `run-sheet.ts` — SETPOINTS
 * AND TRIGGERS BOTH.
 *
 * Verified against the machine: every heat value is a multiple of 5, every
 * airflow value is a multiple of 5, and the drum sits at 80 RPM throughout. An
 * earlier revision claimed seven airflow values were unreachable on a 10-step
 * control. That was wrong, and NO VALUE HAS BEEN CHANGED to satisfy it.
 *
 * The triggers are transcribed from the run sheet's own `condition` column
 * rather than reconstructed, because reading them turned up two shapes a
 * scalar would have destroyed:
 *
 *   "BT ~135–140°"  is a WINDOW, and is not the same claim as 137
 *   "~15–20 s"      is a WINDOW, and is not the same claim as 17
 *
 * and one that a fixed number would have quietly detached from its inputs: the
 * Maillard rows are fractions THROUGH the phase, whose displayed bead
 * temperature is interpolated from this profile's own dry-end and first-crack
 * baselines. Freezing the interpolated value would leave it behind the moment
 * either baseline is calibrated.
 */
const BT = "beadProbe";
const btAt = (value: number): StepTrigger => ({
  kind: "SENSOR_VALUE", sensorId: BT, unit: "CELSIUS", value: guess(value),
});
const btBetween = (min: number, max: number): StepTrigger => ({
  kind: "SENSOR_WINDOW", sensorId: BT, unit: "CELSIUS", range: guess({ min, max }),
});
const atEvent = (event: RoastEventValue, afterSeconds?: number): StepTrigger => ({
  kind: "ROAST_EVENT", event,
  ...(afterSeconds == null ? {} : { afterSeconds: guess(afterSeconds) }),
});
const throughMaillard = (fraction: number): StepTrigger => ({
  kind: "PHASE_FRACTION", phase: "MAILLARD", fraction: guess(fraction),
});

const AUTHORED_STAGES: readonly {
  stepId: string;
  stage: string;
  trigger: StepTrigger;
  heater: number | null;
  airflow: number;
}[] = [
  // "BT 220°" — soak the drum until the reading settles.
  { stepId: "s1", stage: "Preheat", trigger: btAt(220), heater: null, airflow: 20 },
  // The only step with a clock position. Its BT target is the ChargeTarget.
  { stepId: "s2", stage: "Charge", trigger: { kind: "TIME", atSeconds: guess(0) }, heater: 40, airflow: 10 },
  // "~0:15–0:20", no condition. A window, stored as one.
  { stepId: "s3", stage: "End soak", trigger: { kind: "TIME_WINDOW", seconds: guess({ min: 15, max: 20 }) }, heater: 100, airflow: 10 },
  { stepId: "s4", stage: "Turning point", trigger: atEvent("TURNING_POINT"), heater: 100, airflow: 10 },
  { stepId: "s5", stage: "Rise", trigger: btAt(120), heater: 100, airflow: 15 },
  { stepId: "s6", stage: "Rise", trigger: btBetween(135, 140), heater: 95, airflow: 20 },
  { stepId: "s7", stage: "Rise", trigger: btAt(150), heater: 90, airflow: 25 },
  { stepId: "s8", stage: "Rise", trigger: btBetween(158, 160), heater: 85, airflow: 30 },
  // The bead temperature for dry end lives in profile.dryEndTempC, labelled a
  // starting guess. The step fires on the event; the baseline is calibratable.
  { stepId: "s9", stage: "Dry end", trigger: atEvent("DRY_END"), heater: 80, airflow: 40 },
  { stepId: "s10", stage: "Early Maillard", trigger: throughMaillard(0.2), heater: 75, airflow: 45 },
  { stepId: "s11", stage: "Mid Maillard", trigger: throughMaillard(0.45), heater: 65, airflow: 55 },
  { stepId: "s12", stage: "Late Maillard", trigger: throughMaillard(0.7), heater: 55, airflow: 65 },
  { stepId: "s13", stage: "Approaching FC", trigger: throughMaillard(0.9), heater: 50, airflow: 75 },
  { stepId: "s14", stage: "First crack", trigger: atEvent("FIRST_CRACK_START"), heater: 50, airflow: 80 },
  { stepId: "s15", stage: "FC + 0:20", trigger: atEvent("FIRST_CRACK_START", 20), heater: 40, airflow: 90 },
  { stepId: "s16", stage: "FC + 0:50", trigger: atEvent("FIRST_CRACK_START", 50), heater: 30, airflow: 95 },
  // Drop closes the development window; its bead target is derived from the
  // first-crack baseline and deltaBtC, both of which the profile owns.
  { stepId: "s17", stage: "Drop", trigger: { kind: "PHASE_FRACTION", phase: "DEVELOPMENT", fraction: guess(1) }, heater: 0, airflow: 100 },
];

const DRUM_RPM = 80;

const authoredSequence = (): ProfileControlSequence =>
  AUTHORED_STAGES.map((row) => ({
    stepId: row.stepId,
    stage: row.stage,
    trigger: row.trigger,
    setpoints: [
      { channelId: "heater", value: guess(row.heater) },
      { channelId: "airflow", value: guess(row.airflow) },
      { channelId: "drum", value: guess(DRUM_RPM) },
    ],
  }));

const EMPTY_PATCH: SequencePatch = { setpointOverrides: [], triggerOverrides: [] };

/**
 * GENTLER steps the early full-heat stages down by one increment.
 *
 * STRONGER cannot step them UP — the base sequence already peaks at 100, which
 * is a real property of the machine, not an authored choice. So it holds full
 * heat one stage longer instead, bringing s6 back up to 100.
 *
 * NO TIMING OVERRIDE IS AUTHORED, because these stages run on cues and there is
 * no clock to move. The mechanism exists for a machine whose sequence is
 * time-driven; nothing here pretends to use it.
 *
 * These two patches are the weakest guesses in the profile and are the first
 * thing real roasts should overturn.
 */
const authoredEarlyEnergy = (): Record<BiasValue, SequencePatch> => ({
  GENTLER: {
    setpointOverrides: [
      { stepId: "s3", channelId: "heater", value: guess(95) },
      { stepId: "s4", channelId: "heater", value: guess(95) },
      { stepId: "s5", channelId: "heater", value: guess(95) },
    ],
    triggerOverrides: [],
  },
  STANDARD: EMPTY_PATCH,
  STRONGER: {
    setpointOverrides: [{ stepId: "s6", channelId: "heater", value: guess(100) }],
    triggerOverrides: [],
  },
});

const chargeAt = (value: number): Sourced<ChargeTarget> =>
  guess({ sensorId: "beadProbe", value, unit: "CELSIUS" });

/** The six nominal batch sizes the M10 is used at. */
const M10_BATCH_SIZES = [500, 600, 700, 800, 900, 1000] as const;

/**
 * What each profile holds before anyone has roasted at that size.
 *
 * ALL SIX IDENTICAL, deliberately. The test applied was: is there a written
 * record of a control sequence genuinely used at this size? There is not — the
 * only sequence in this repo is the one in run-sheet.ts, mirrored from a design
 * mock that attaches no batch size to it. Authoring six DIFFERENT sequences
 * would manufacture batch-specific detail no evidence supports.
 *
 * Identical VALUES, separate OWNERSHIP. Each profile gets its own objects so
 * calibrating 500 g cannot silently move 1000 g.
 *
 * Nothing here is a machine default, and nothing becomes one by being seeded.
 */
export const authoredStartingProfiles = (
  machine: Machine,
): MachineBatchProfile[] =>
  M10_BATCH_SIZES.map((nominalBatchSizeG) => ({
    id: `${machine.name}:${nominalBatchSizeG}`,
    machineId: machine.name,
    nominalBatchSizeG,
    revision: 0,
    batchPrior: null,

    charge: {
      GENTLER: chargeAt(209),
      STANDARD: chargeAt(211),
      STRONGER: chargeAt(213),
    },
    baseSequence: authoredSequence(),
    earlyEnergy: authoredEarlyEnergy(),

    // Today's authored windows, carried over unchanged. Drying comes from the
    // middle row of the retiring heat-tolerance table; the rest from the omni
    // cup goal, which becomes the zero point once goals turn into offsets.
    dryingSeconds: guess({ min: 315, max: 335 }),
    maillardSeconds: guess({ min: 185, max: 205 }),
    developmentSeconds: guess({ min: 75, max: 90 }),
    deltaBtC: guess({ min: 6, max: 7 }),

    turningPointSeconds: guess(55),
    turningPointTempC: guess(95),
    // 165 is an authored starting point, not a calibrated reading. It has never
    // been measured on this probe and is labelled accordingly.
    dryEndTempC: guess(165),
    firstCrackTempC: guess(193),

    firstRoastHeuristicId: null,
  }));
