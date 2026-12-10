import {
  weakestSource,
  type NumberSourceValue,
  type Sourced,
} from "./number-source";
import type { Range, RoastEventValue, RoastPhaseValue } from "./step-trigger";

/**
 * How a phase measures its own progress.
 *
 * `PHASE_FRACTION` is ONE trigger shape doing TWO genuinely different jobs:
 *
 *   MAILLARD 0.45      progress runs between two SENSOR BASELINES
 *   DEVELOPMENT 1.0    progress runs as a DURATION after an event
 *
 * Defining `PHASE_FRACTION` as a single arithmetic operation would force one of
 * those to be expressed as the other, and the Maillard rows would each have to
 * restate the rule — so the day the rule changed, four triggers would have to
 * agree to change with it.
 *
 * The PHASE owns the mechanics. A trigger says only which phase and how far
 * through, which is all the roast instruction ever said.
 */
export type PhaseProgressBasis =
  | {
      kind: "SENSOR_BASELINES";
      from: PhaseBaselineName;
      to: PhaseBaselineName;
    }
  | {
      kind: "TARGET_DURATION";
      after: RoastEventValue;
      window: "developmentSeconds";
    };

export type PhaseBaselineName =
  | "chargeTempC"
  | "dryEndTempC"
  | "firstCrackTempC";

export const PHASE_PROGRESS_BASIS: Record<RoastPhaseValue, PhaseProgressBasis> = {
  DRYING: { kind: "SENSOR_BASELINES", from: "chargeTempC", to: "dryEndTempC" },
  MAILLARD: { kind: "SENSOR_BASELINES", from: "dryEndTempC", to: "firstCrackTempC" },
  DEVELOPMENT: {
    kind: "TARGET_DURATION",
    after: "FIRST_CRACK_START",
    window: "developmentSeconds",
  },
};

/** The profile values a phase cue is worked out from. */
export interface PhaseBaselines {
  chargeTempC: Sourced<number>;
  dryEndTempC: Sourced<number>;
  firstCrackTempC: Sourced<number>;
  developmentSeconds: Sourced<Range>;
  /** Which probe the temperature baselines are read on. */
  sensorId: string;
}

export interface CueInput {
  name: string;
  value: number | Range;
  source: NumberSourceValue;
}

/**
 * A derived cue, with everything needed to defend it.
 *
 * The PROFILE stores the relationship — `PHASE_FRACTION(MAILLARD, 0.45)` — and
 * a RESOLVED PLAN may snapshot the result. That split is what gives both
 * behaviours at once: calibrating the dry-end baseline changes what a NEW plan
 * shows, while an old saved plan still shows exactly what it was planned
 * against. Neither is possible if only one of the two is kept.
 */
export type ResolvedCue = (
  | { kind: "TEMPERATURE"; sensorId: string; value: number }
  | { kind: "SECONDS_AFTER_EVENT"; event: RoastEventValue; seconds: Range }
) & {
  /** Weakest of the inputs. A value worked out from a guess is still a guess. */
  source: NumberSourceValue;
  inputs: readonly CueInput[];
};

/**
 * Work out where a fraction through a phase actually falls.
 *
 * Returns null rather than a number when an baseline it needs was never
 * recorded. A cue interpolated from a missing endpoint would look exactly like
 * one interpolated from a real measurement.
 */
export const resolvePhaseCue = (
  phase: RoastPhaseValue,
  fraction: number,
  baselines: PhaseBaselines,
): ResolvedCue | null => {
  const basis = PHASE_PROGRESS_BASIS[phase];

  if (basis.kind === "SENSOR_BASELINES") {
    const from = baselines[basis.from];
    const to = baselines[basis.to];
    if (from.value == null || to.value == null) return null;
    return {
      kind: "TEMPERATURE",
      sensorId: baselines.sensorId,
      value: from.value + fraction * (to.value - from.value),
      source: weakestSource([from.source, to.source]),
      inputs: [
        { name: basis.from, value: from.value, source: from.source },
        { name: basis.to, value: to.value, source: to.source },
      ],
    };
  }

  const window = baselines[basis.window];
  if (window.value == null) return null;
  return {
    kind: "SECONDS_AFTER_EVENT",
    event: basis.after,
    seconds: {
      min: window.value.min * fraction,
      max: window.value.max * fraction,
    },
    source: weakestSource([window.source]),
    inputs: [{ name: basis.window, value: window.value, source: window.source }],
  };
};
