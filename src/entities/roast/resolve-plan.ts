import type {
  BiasValue,
  MachineBatchProfile,
  ProfileControlSequence,
  SequencePatch,
} from "./batch-profile";
import {
  assertValidChargeTarget,
  channel,
  isReachable,
  type ChargeTarget,
  type Machine,
  type MachineControlChannel,
  type MachineSensor,
} from "./machine";
import type { CupGoalOffsets } from "./cup-goal";
import { weakestSource, type NumberSourceValue, type Sourced } from "./number-source";
import { resolvePhaseCue, type CueInput, type PhaseBaselines } from "./phase-progress";
import {
  roastTargetBaselineFromProfile,
  type RoastTargetBaseline,
} from "./roast-target";
import { assertValidTrigger, type Range, type StepTrigger } from "./step-trigger";

/** The executable sequence. Plain — nothing driving the machine carries a label. */
export interface ResolvedStep {
  stepId: string;
  stage: string;
  trigger: StepTrigger;
  setpoints: readonly { channelId: string; value: number | null }[];
}

export interface ResolvedSourceEntry {
  stepId: string;
  channelId: string;
  source: NumberSourceValue;
  /** Set when an early-energy patch supplied this value rather than the base. */
  fromBias?: BiasValue;
}

/** A phase cue, worked out once, at the moment the plan was made. */
export interface ResolvedCue {
  stepId: string;
  kind: "TEMPERATURE" | "SECONDS_AFTER_EVENT";
  sensorId?: string;
  value?: number;
  seconds?: Range;
  source: NumberSourceValue;
  inputs: readonly CueInput[];
}

export interface PhaseTargets {
  dryingSeconds: Range | null;
  maillardSeconds: Range | null;
  developmentSeconds: Range | null;
  deltaBtC: Range | null;
  /** Where each target came from. A composition is only as good as its inputs. */
  sources: {
    dryingSeconds: NumberSourceValue;
    maillardSeconds: NumberSourceValue;
    developmentSeconds: NumberSourceValue;
    deltaBtC: NumberSourceValue;
  };
}

/** Just the phase windows a goal composes onto. */
export interface PhaseBearingProfile {
  dryingSeconds: Sourced<Range>;
  maillardSeconds: Sourced<Range>;
}



export interface MachineSnapshot {
  name: string;
  controlChannels: readonly MachineControlChannel[];
  sensors: readonly MachineSensor[];
}

/**
 * Machine/profile expectations snapshotted with the plan. These are planning
 * inputs, never observations: a later roast measurement is stored separately.
 */
export interface ThermalExpectations {
  turningPointSeconds: Sourced<number>;
  turningPointTempC: Sourced<number>;
  dryEndTempC: Sourced<number>;
  firstCrackTempC: Sourced<number>;
}

export interface ResolvedPlan {
  resolvedSequence: readonly ResolvedStep[];
  resolvedCharge: ChargeTarget;
  resolvedChargeSource: NumberSourceValue;
  resolvedTargets: PhaseTargets;
  resolvedSources: readonly ResolvedSourceEntry[];
  resolvedCues: readonly ResolvedCue[];
  thermalExpectations: ThermalExpectations;
  machineSnapshot: MachineSnapshot;
  profileRevision: number;
  heuristicId: string;
  heuristicVersion: string;
}

/**
 * A control sequence borrowed from ONE past roast, by hand, as a starting point.
 *
 * It is not a second kind of profile and it carries no opinion about the coffee
 * it came from. The only reason it can be executed here at all is that the
 * caller has already established it was resolved against THIS
 * MachineBatchProfile.id — the same hard boundary the same-lot copy obeys.
 * Nothing in this file scales, interpolates or otherwise adapts it, because
 * there is no defined transformation between two batch sizes and inventing one
 * would fabricate a roast nobody ran.
 */
export interface BorrowedStartingPoint {
  /** The source roast's sequence, plain — already resolved, already executable. */
  sequence: readonly ResolvedStep[];
  charge: ChargeTarget;
  chargeSource: NumberSourceValue;
  /** The source plan's own labels, carried across unchanged. */
  sources: readonly ResolvedSourceEntry[];
}

interface ResolveInputBase {
  machine: Machine;
  profile: MachineBatchProfile;
  cupGoal: CupGoalOffsets;
  heuristic: { id: string; version: string };
}

export interface ResolveFromProfileInput extends ResolveInputBase {
  chargeBias: BiasValue;
  earlyEnergyBias: BiasValue;
  startingPoint?: undefined;
}

/**
 * The biases are absent, not defaulted. A borrowed sequence is already the
 * result of somebody's early-energy decision; patching a second one onto it
 * would be arithmetic performed on another roast.
 */
export interface ResolveFromStartingPointInput extends ResolveInputBase {
  startingPoint: BorrowedStartingPoint;
  chargeBias?: undefined;
  earlyEnergyBias?: undefined;
}

export type ResolveInput = ResolveFromProfileInput | ResolveFromStartingPointInput;

export const stepById = <T extends { stepId: string }>(
  steps: readonly T[],
  stepId: string,
): T => {
  const found = steps.find((s) => s.stepId === stepId);
  if (!found) throw new Error(`no step "${stepId}"`);
  return found;
};

export const sourceOf = (
  plan: ResolvedPlan,
  stepId: string,
  channelId: string,
): ResolvedSourceEntry => {
  const found = plan.resolvedSources.find(
    (s) => s.stepId === stepId && s.channelId === channelId,
  );
  if (!found) throw new Error(`no source for ${stepId} · ${channelId}`);
  return found;
};

/**
 * A trigger override may change WHEN a step fires, never WHAT KIND of thing
 * fires it.
 *
 * "45% through Maillard" and "at 0:45" are not the same instruction. Silently
 * swapping one for the other would fabricate a roast nobody planned — the
 * semantic-trigger equivalent of a +20 s correction turning a cue-driven step
 * into one at 0:20. Retiming a TIME trigger is legitimate; converting a
 * PHASE_FRACTION into a TIME is not, and there is no defined transformation
 * between kinds to fall back on.
 *
 * A step that needs a different KIND of trigger is a different base sequence,
 * and therefore a different profile.
 */
const overrideTrigger = (current: StepTrigger, next: StepTrigger): StepTrigger => {
  if (current.kind !== next.kind)
    throw new Error(
      `cannot replace a ${current.kind} trigger with a ${next.kind} one — ` +
        `a step that fires on a different kind of thing belongs in a different profile`,
    );
  return next;
};

/**
 * Step 2 of the order. Applies the selected bias's patch onto a CLONE.
 *
 * The patch may override values; it may NOT add or remove steps. A bias changes
 * how the machine is driven through the roast, not what the steps of the roast
 * are.
 */
const applyPatch = (
  base: ProfileControlSequence,
  patch: SequencePatch,
  bias: BiasValue,
): { steps: ProfileControlSequence; fromBias: Set<string> } => {
  const steps = base.map((step) => ({
    ...step,
    setpoints: step.setpoints.map((sp) => ({ ...sp })),
  }));
  const fromBias = new Set<string>();

  for (const override of patch.triggerOverrides) {
    const step = steps.find((s) => s.stepId === override.stepId);
    if (!step) throw new Error(`${bias} patch names step "${override.stepId}", which is not in the sequence`);
    step.trigger = overrideTrigger(step.trigger, override.trigger);
  }

  for (const override of patch.setpointOverrides) {
    const step = steps.find((s) => s.stepId === override.stepId);
    if (!step) throw new Error(`${bias} patch names step "${override.stepId}", which is not in the sequence`);
    const setpoint = step.setpoints.find((sp) => sp.channelId === override.channelId);
    if (!setpoint)
      throw new Error(
        `${bias} patch sets channel "${override.channelId}" at step "${override.stepId}", which does not set it`,
      );
    // The OVERRIDE's source travels with its value. Keeping the base's label
    // would show 100 as a starting guess when it was measured, and nobody could
    // then find out where it came from.
    setpoint.value = override.value;
    fromBias.add(`${override.stepId}:${override.channelId}`);
  }

  return { steps, fromBias };
};

/**
 * Step 3. TARGETS ONLY — no ControlStep trigger moves here, ever.
 *
 * EACH BOUND SHIFTS BY ITS OWN OFFSET. Four of the five cup goals have offsets
 * whose low and high differ, so a single number per phase would silently
 * reshape them — and an omni-only test would stay green, because omni's offsets
 * are zero everywhere.
 *
 * THE RESULT INHERITS THE WEAKEST INPUT. A calibrated profile base composed
 * with a guessed offset is still a guess: precise arithmetic cannot upgrade
 * weak evidence, the same rule that keeps a 177.6 degree Maillard cue a
 * starting guess.
 */
export const applyGoalOffsets = (
  profile: PhaseBearingProfile,
  roastTarget: RoastTargetBaseline,
  goal: CupGoalOffsets,
): PhaseTargets => {
  const shift = (base: Sourced<Range>, offset: Sourced<Range>): Range | null =>
    base.value == null || offset.value == null
      ? null
      : { min: base.value.min + offset.value.min, max: base.value.max + offset.value.max };

  const from = (base: Sourced<Range>, offset: Sourced<Range>): NumberSourceValue =>
    weakestSource([base.source, offset.source]);

  return {
    // Drying has no offset, deliberately: no cup goal claims to move it. It
    // keeps the profile's own label rather than becoming a composition.
    dryingSeconds: profile.dryingSeconds.value,
    maillardSeconds: shift(profile.maillardSeconds, goal.maillardSeconds),
    developmentSeconds: shift(roastTarget.developmentSeconds, goal.developmentSeconds),
    deltaBtC: shift(roastTarget.deltaBtC, goal.deltaBtC),
    sources: {
      dryingSeconds: profile.dryingSeconds.source,
      maillardSeconds: from(profile.maillardSeconds, goal.maillardSeconds),
      developmentSeconds: from(roastTarget.developmentSeconds, goal.developmentSeconds),
      deltaBtC: from(roastTarget.deltaBtC, goal.deltaBtC),
    },
  };
};

/**
 * Step 5. Runs on the COMPOSED result, never on the base alone.
 *
 * It takes the PLAIN sequence — the one the machine will actually be driven
 * by — so that a sequence borrowed from a past roast is validated by exactly
 * the same code as one composed from the profile. A borrowed sequence gets no
 * exemption for having been executed once already: the profile may have been
 * recalibrated, and the machine is the authority on what it can do today.
 */
const assertExecutable = (machine: Machine, steps: readonly ResolvedStep[]): void => {
  for (const step of steps) {
    assertValidTrigger(machine, step.trigger);
    for (const setpoint of step.setpoints) {
      const ch = channel(machine, setpoint.channelId);
      if (!isReachable(ch, setpoint.value))
        throw new Error(
          `${machine.name} cannot set ${setpoint.channelId} to ${setpoint.value} at step "${step.stepId}"`,
        );
    }
  }
};

/**
 * THE resolution order. Each stage touches exactly what its comment says.
 *
 *   1. base          clone profile.baseSequence — the profile is never mutated
 *   2. early energy  apply the SELECTED bias's patch
 *   3. cup goal      compose offsets onto the phase windows — TARGETS ONLY
 *   4. charge        select the bias's target, validated against a real sensor
 *   5. validate      the COMPOSED result, not the base
 *   6. snapshot      freeze, and store by value on the plan
 *
 * Validation deliberately runs last. Validating the profile first and trusting
 * the patch because it came from the same profile is the easy mistake: a valid
 * base plus an unreachable override composes to something the machine cannot do.
 *
 * A BORROWED STARTING POINT REPLACES STEPS 1, 2 AND 4 AND NOTHING ELSE. It
 * supplies the sequence and the charge; every other stage runs on the CURRENT
 * coffee's inputs exactly as it always does. That is the whole difference
 * between borrowing a starting point and adopting another coffee's worldview:
 * the phase windows below are composed from THIS profile and THIS cup goal, the
 * cues are re-derived against THIS profile's baselines, and the thermal
 * expectations, machine snapshot and profile revision are today's. Nothing from
 * the source coffee — its density, its moisture, its goal, its approval —
 * reaches this function at all, because none of it is in the input type.
 */
export const resolvePlan = (input: ResolveInput): ResolvedPlan => {
  const { machine, profile, cupGoal, heuristic, startingPoint } = input;

  // Steps 1–2. A borrowed sequence IS the base: it was already resolved, and
  // already patched, by the plan the source roast ran on.
  const patched = startingPoint
    ? null
    : applyPatch(
        profile.baseSequence,
        profile.earlyEnergy[input.earlyEnergyBias],
        input.earlyEnergyBias,
      );

  const resolvedTargets = applyGoalOffsets(
    profile,
    roastTargetBaselineFromProfile(profile),
    cupGoal,
  );

  const resolvedCharge = startingPoint
    ? startingPoint.charge
    : profile.charge[input.chargeBias!].value;
  if (!resolvedCharge)
    throw new Error(`no ${input.chargeBias} charge target on ${profile.id}`);
  assertValidChargeTarget(machine, resolvedCharge);
  const resolvedChargeSource = startingPoint
    ? startingPoint.chargeSource
    : profile.charge[input.chargeBias!].source;

  // Step 6's sequence, built early because step 5 validates the plain form and
  // a borrowed sequence has no other form to validate.
  const resolvedSequence: ResolvedStep[] = (
    startingPoint
      ? startingPoint.sequence.map((step) => ({
          stepId: step.stepId,
          stage: step.stage,
          trigger: step.trigger,
          setpoints: step.setpoints.map((sp) => ({ ...sp })),
        }))
      : patched!.steps.map((step) => ({
          stepId: step.stepId,
          stage: step.stage,
          trigger: step.trigger,
          setpoints: step.setpoints.map((sp) => ({
            channelId: sp.channelId,
            value: sp.value.value,
          })),
        }))
  );

  assertExecutable(machine, resolvedSequence);

  // Cues are worked out ONCE, here, from the baselines as they stand now. A later
  // calibration moves a NEW plan's cue and leaves this one exactly as it was.
  const baselines: PhaseBaselines = {
    chargeTempC: { value: resolvedCharge.value, source: resolvedChargeSource },
    dryEndTempC: profile.dryEndTempC,
    firstCrackTempC: profile.firstCrackTempC,
    // Development cues follow the resolved roast target, including the cup
    // goal. The goal still never changes a machine setpoint or trigger.
    developmentSeconds: {
      value: resolvedTargets.developmentSeconds,
      source: resolvedTargets.sources.developmentSeconds,
    },
    sensorId: resolvedCharge.sensorId,
  };

  const resolvedCues: ResolvedCue[] = [];
  for (const step of resolvedSequence) {
    if (step.trigger.kind !== "PHASE_FRACTION") continue;
    const cue = resolvePhaseCue(step.trigger.phase, step.trigger.fraction.value ?? 0, baselines);
    if (cue) resolvedCues.push({ stepId: step.stepId, ...cue });
  }

  /**
   * Step 6. The sequence goes out PLAIN; the labels travel beside it.
   *
   * A borrowed sequence keeps the SOURCE PLAN'S OWN LABELS, exactly as the
   * same-lot copy does. Restamping them would claim to know something about
   * where those numbers came from that this function was never told.
   */
  const resolvedSources: ResolvedSourceEntry[] = startingPoint
    ? startingPoint.sources.map((entry) => ({
        stepId: entry.stepId,
        channelId: entry.channelId,
        source: entry.source,
      }))
    : patched!.steps.flatMap((step) =>
        step.setpoints.map((sp) => ({
          stepId: step.stepId,
          channelId: sp.channelId,
          source: sp.value.source,
          ...(patched!.fromBias.has(`${step.stepId}:${sp.channelId}`)
            ? { fromBias: input.earlyEnergyBias! }
            : {}),
        })),
      );

  return Object.freeze({
    resolvedSequence: Object.freeze(resolvedSequence),
    resolvedCharge,
    resolvedChargeSource,
    resolvedTargets,
    resolvedSources: Object.freeze(resolvedSources),
    resolvedCues: Object.freeze(resolvedCues),
    thermalExpectations: {
      turningPointSeconds: { ...profile.turningPointSeconds },
      turningPointTempC: { ...profile.turningPointTempC },
      dryEndTempC: { ...profile.dryEndTempC },
      firstCrackTempC: { ...profile.firstCrackTempC },
    },
    machineSnapshot: {
      name: machine.name,
      controlChannels: machine.controlChannels,
      sensors: machine.sensors,
    },
    profileRevision: profile.revision,
    heuristicId: heuristic.id,
    heuristicVersion: heuristic.version,
  });
};
