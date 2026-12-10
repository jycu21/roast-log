import type { ChannelUnit, Machine } from "./machine";
import type { Sourced } from "./number-source";

export interface Range {
  min: number;
  max: number;
}

/** Named moments a roast passes through. Each is observed, not scheduled. */
export const ROAST_EVENTS = [
  "TURNING_POINT",
  "DRY_END",
  "FIRST_CRACK_START",
  "SECOND_CRACK_START",
  "DROP",
] as const;
export type RoastEventValue = (typeof ROAST_EVENTS)[number];

export const ROAST_PHASES = ["DRYING", "MAILLARD", "DEVELOPMENT"] as const;
export type RoastPhaseValue = (typeof ROAST_PHASES)[number];

/**
 * What makes a step happen.
 *
 * `atSeconds: number | null` was not enough. Sixteen of the M10's seventeen
 * authored stages have no clock position, so null was carrying the whole
 * meaning of "wait for BT ~95°", "at dry end", "20 s after first crack" — and
 * carrying it nowhere. The trigger lived in run-sheet display code, which means
 * a saved plan was not self-contained: editing that code would change what an
 * old plan meant, and a copied reference roast could not say what caused its
 * step to fire.
 *
 * A sensor trigger names its probe for the same reason a ChargeTarget does:
 * 165 °C on a bead probe is not 165 °C on an inlet probe, and a bare number
 * invites the comparison the architecture forbids.
 */
export type StepTrigger =
  /** A clock position. Only the charge itself has one on the M10. */
  | { kind: "TIME"; atSeconds: Sourced<number> }
  /**
   * A clock WINDOW. "Soak 15–20 s" is a window, and collapsing it to 17 would
   * make the stored representation look more certain than the instruction was.
   */
  | { kind: "TIME_WINDOW"; seconds: Sourced<Range> }
  | { kind: "SENSOR_VALUE"; sensorId: string; unit: ChannelUnit; value: Sourced<number> }
  /** "BT ~135–140°" is a window too, and is not the same claim as 137. */
  | { kind: "SENSOR_WINDOW"; sensorId: string; unit: ChannelUnit; range: Sourced<Range> }
  /** `afterSeconds` expresses "FC + 0:20" without inventing an absolute time. */
  | { kind: "ROAST_EVENT"; event: RoastEventValue; afterSeconds?: Sourced<number> }
  /**
   * A fraction through a phase — what the Maillard rows actually are. The bead
   * temperature shown beside them is INTERPOLATED from the profile's own dry-end
   * and first-crack baselines, so storing a fixed number would freeze a
   * derivation and quietly detach it from the baselines it was derived from.
   */
  | { kind: "PHASE_FRACTION"; phase: RoastPhaseValue; fraction: Sourced<number> }
  /** Anything a human watches for that nothing above describes. */
  | { kind: "MANUAL_CUE"; label: string };

/**
 * A trigger reading a probe must name a probe the machine has.
 *
 * Same rule and same reasoning as a charge target: a reading against a sensor
 * that does not exist is a number with no meaning, and it looks exactly like a
 * number with one.
 */
export const assertValidTrigger = (
  machine: Pick<Machine, "sensors"> & { name?: string },
  trigger: StepTrigger,
): void => {
  if (trigger.kind !== "SENSOR_VALUE" && trigger.kind !== "SENSOR_WINDOW") return;
  const sensor = machine.sensors.find((s) => s.id === trigger.sensorId);
  if (!sensor)
    throw new Error(
      `${machine.name ?? "this machine"} has no sensor "${trigger.sensorId}"`,
    );
  if (sensor.unit !== trigger.unit)
    throw new Error(
      `trigger unit ${trigger.unit} does not match sensor ${sensor.id} (${sensor.unit})`,
    );
};

/** What the run sheet prints. Display only — nothing keys off this string. */
export const describeTrigger = (trigger: StepTrigger, sensorLabel = "BT"): string => {
  switch (trigger.kind) {
    case "TIME":
      return `at ${trigger.atSeconds.value ?? "—"}s`;
    case "TIME_WINDOW":
      return trigger.seconds.value
        ? `${trigger.seconds.value.min}–${trigger.seconds.value.max}s`
        : "—";
    case "SENSOR_VALUE":
      return `${sensorLabel} ~${trigger.value.value ?? "—"}°`;
    case "SENSOR_WINDOW":
      return trigger.range.value
        ? `${sensorLabel} ~${trigger.range.value.min}–${trigger.range.value.max}°`
        : "—";
    case "ROAST_EVENT": {
      const at = trigger.afterSeconds?.value;
      const name = trigger.event.toLowerCase().replaceAll("_", " ");
      return at ? `${name} + ${at}s` : `at ${name}`;
    }
    case "PHASE_FRACTION":
      return `${Math.round((trigger.fraction.value ?? 0) * 100)}% through ${trigger.phase.toLowerCase()}`;
    case "MANUAL_CUE":
      return trigger.label;
  }
};
