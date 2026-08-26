import type { StepTrigger } from "./step-trigger";

/**
 * A control step, machine-agnostic.
 *
 * Replaces { heat, air, drum }, which hard-coded one machine's channels and
 * would have forced a null drum onto every row of every fluid-bed roast — a
 * value reading "not recorded" when the truth is "does not exist".
 *
 * stepId is stable across edits. Corrections address it, NEVER the stage text,
 * so renaming a stage cannot silently re-target a historical correction.
 */
export interface ControlSetpoint {
  channelId: string;
  value: number | null;
}

export interface ControlStep {
  stepId: string;
  stage: string;
  /**
   * What makes this step happen. The SAME structure a resolved plan carries —
   * corrections apply to the executable sequence, and a second shape here
   * would mean the two drift apart.
   */
  trigger: StepTrigger;
  setpoints: readonly ControlSetpoint[];
}

export type ControlSequence = readonly ControlStep[];

/**
 * A deliberate departure from the plan.
 *
 * Generic over channels: RAISE_HEAT / HOLD_AIR / CHANGED_DRUM are gone because
 * they baked in three channels. CHANNEL_SETPOINT_CHANGE expresses any change to
 * any channel on any machine, including one with two energy inputs or none.
 *
 * OTHER is never materialised — inferring what an unstructured note meant would
 * fabricate a sequence nobody ran.
 */
export type RoastCorrection =
  | { kind: "STEP_TIMING_CHANGE"; stepId: string; deltaSeconds: number }
  | {
      kind: "CHANNEL_SETPOINT_CHANGE";
      stepId: string;
      channelId: string;
      actualValue: number;
    }
  | { kind: "DROP_TIMING_CHANGE"; deltaSeconds: number }
  | { kind: "OTHER"; stepId?: string; note: string };

export interface UnappliedCorrection {
  correction: RoastCorrection;
  /** Plain language, shown to the roaster. Never a code. */
  reason: string;
}

export interface AppliedCorrections {
  /** The executed sequence: the plan with every deterministic change folded in. */
  sequence: ControlSequence;
  /** Corrections that could not be applied. Shown and confirmed, never guessed. */
  needsConfirmation: readonly UnappliedCorrection[];
  /** Drop moved by this much. Belongs to the roast, not to any step. */
  dropDeltaSeconds: number;
}

/**
 * old plan + deterministic corrections = the executed sequence.
 *
 * What earns a roast its reference flag is the COMBINATION. Copying the old
 * plan alone would discard the adjustment that made the roast worth repeating.
 *
 * Anything that cannot be applied deterministically comes back in
 * needsConfirmation rather than being approximated. A sequence nobody ran is
 * the failure this whole model exists to prevent, and it is worse than an
 * unanswered question because it does not look like one.
 */
export const applyCorrections = (
  plan: ControlSequence,
  corrections: readonly RoastCorrection[],
): AppliedCorrections => {
  const sequence: ControlStep[] = plan.map((step) => ({
    ...step,
    setpoints: step.setpoints.map((sp) => ({ ...sp })),
  }));
  const needsConfirmation: UnappliedCorrection[] = [];
  let dropDeltaSeconds = 0;

  const ask = (correction: RoastCorrection, reason: string) =>
    needsConfirmation.push({ correction, reason });

  for (const correction of corrections) {
    if (correction.kind === "OTHER") {
      ask(correction, "This note cannot be applied automatically — confirm what it changed.");
      continue;
    }

    if (correction.kind === "DROP_TIMING_CHANGE") {
      dropDeltaSeconds += correction.deltaSeconds;
      continue;
    }

    const step = sequence.find((s) => s.stepId === correction.stepId);
    if (!step) {
      ask(correction, "The step this change refers to is no longer in the plan.");
      continue;
    }

    if (correction.kind === "STEP_TIMING_CHANGE") {
      // A shift of +20s onto a cue is meaningless: there is no clock to move,
      // and turning the cue into one would fabricate an instruction nobody
      // gave. Only a TIME trigger can be retimed.
      if (step.trigger.kind !== "TIME") {
        ask(
          correction,
          `"${step.stage}" runs on a cue rather than a clock — confirm when it happened.`,
        );
        continue;
      }
      step.trigger = {
        ...step.trigger,
        atSeconds: {
          ...step.trigger.atSeconds,
          value: (step.trigger.atSeconds.value ?? 0) + correction.deltaSeconds,
        },
      };
      continue;
    }

    const setpoint = step.setpoints.find((sp) => sp.channelId === correction.channelId);
    if (!setpoint) {
      ask(correction, "The control this change refers to is not set at that step.");
      continue;
    }
    setpoint.value = correction.actualValue;
  }

  return { sequence, needsConfirmation, dropDeltaSeconds };
};
