import type { ChannelUnit, Machine, MachineControlChannel } from "../../../entities/roast/machine";
import type { ResolvedCue, ResolvedStep } from "../../../entities/roast/resolve-plan";
import type { NumberSourceValue } from "../../../entities/roast/number-source";
import { describeTrigger } from "../../../entities/roast/step-trigger";

/**
 * The run sheet as a PROJECTION of a resolved plan, not a second place that
 * understands roasting.
 *
 * Columns come from `machine.controlChannels`. Cells match by `channelId`.
 * Conditions come from the trigger the plan already carries. Nothing here
 * recomputes what fires a step, and nothing infers a column layout.
 */

export interface RunSheetColumn {
  channelId: string;
  label: string;
  unit: ChannelUnit;
  unitLabel?: string;
}

export interface RunSheetCell {
  channelId: string;
  /** Already formatted. "—" for both "leave it" and "not mentioned". */
  text: string;
}

export interface ProjectedRow {
  stepId: string;
  stage: string;
  condition: string;
  /**
   * Where the CONDITION came from. Null when nothing was derived — a roast
   * event fires when it fires, and there is no number to source.
   *
   * An earlier revision printed "log it" on the dry-end row while the same
   * unmeasured 165 quietly generated eight precise-looking Rise and Maillard
   * temperatures. The honesty has to travel with the derivation, not stop at
   * the row that happens to mention the baseline.
   */
  conditionSource: NumberSourceValue | null;
  cells: readonly RunSheetCell[];
}

export interface ProjectedRunSheet {
  columns: readonly RunSheetColumn[];
  rows: readonly ProjectedRow[];
  /**
   * Baselines every derived row rests on that nobody has measured yet, named at
   * the top of the sheet. Empty once they are all real.
   */
  unmeasuredBaselines: readonly string[];
}

const EM_DASH = "—";

/**
 * COLUMNS ARE THE MACHINE'S, ORDERED BY `ordinal`.
 *
 * Not by role: `role` is a coarse hint and a machine may expose two channels
 * with `ENERGY_INPUT`, told apart by id and ordinal. Mapping roles to columns
 * would collapse those two into one "Heat" and rebuild the M10-shaped table the
 * model exists to stop assuming.
 *
 * Not from the rows either. Unioning the channels the rows happen to mention
 * would delete a column whose every value is null — and with it the fact that
 * Preheat deliberately leaves the heater alone.
 */
const columnsOf = (machine: Pick<Machine, "controlChannels">): RunSheetColumn[] =>
  [...machine.controlChannels]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((c) => ({ channelId: c.id, label: c.label, unit: c.unit, unitLabel: c.unitLabel }));

/**
 * Formatting follows the channel's CONFIGURED unit.
 *
 * Percent prints bare, as this sheet always has. Anything else carries its
 * unit, because 80 RPM rendered as 80% is a different instruction and the
 * roaster has no way to tell from the screen.
 */
const UNIT_SUFFIX: Record<ChannelUnit, string> = {
  PERCENT: "",
  RPM: " RPM",
  KPA: " kPa",
  CELSIUS: "°C",
  OTHER: "",
};

const format = (channel: RunSheetColumn, value: number | null): string => {
  // Null is "leave this channel where it is" — NEVER zero. The Drop step really
  // does set heat to 0, and those two must not render alike.
  if (value == null) return EM_DASH;
  const suffix = channel.unitLabel ? ` ${channel.unitLabel}` : UNIT_SUFFIX[channel.unit];
  return `${value}${suffix}`;
};

/** The source of a trigger's own number, where it has one. */
const triggerSource = (trigger: ResolvedStep["trigger"]): NumberSourceValue | null => {
  switch (trigger.kind) {
    case "TIME": return trigger.atSeconds.source;
    case "TIME_WINDOW": return trigger.seconds.source;
    case "SENSOR_VALUE": return trigger.value.source;
    case "SENSOR_WINDOW": return trigger.range.source;
    case "PHASE_FRACTION": return trigger.fraction.source;
    // An event fires when it fires. There is no number, so there is nothing to
    // label — and inventing a source here would be the dishonesty in reverse.
    case "ROAST_EVENT":
    case "MANUAL_CUE":
      return null;
  }
};

const PHASE_LABEL: Record<string, string> = {
  DRYING: "drying",
  MAILLARD: "Maillard",
  DEVELOPMENT: "development",
};

/**
 * What to watch for, in the operator's terms.
 *
 * ROUNDED FOR THE EYE. `177.6` is arithmetic performed on two guessed baselines;
 * printing the decimal would make it look like a reading. The stored cue keeps
 * its full precision.
 *
 * A phase-fraction cue carries its phase, because `~178°C` alone loses the one
 * thing that makes it checkable at the machine. `MAILLARD 0.45` does NOT mean
 * "45% of Maillard elapsed" — it is 45% of the way through the configured
 * dry-end→first-crack sensor span, and the wording has to survive that.
 */
const describeCue = (
  cue: ResolvedCue,
  trigger: ResolvedStep["trigger"],
): string => {
  if (cue.kind === "SECONDS_AFTER_EVENT")
    return `first crack + ${cue.seconds?.min}–${cue.seconds?.max}s`;

  // "BT" throughout, as the whole design does. The sensor's own label is a
  // display name — "Bead probe" — and putting it in the dominant cue line costs
  // the glanceability this row exists for. Which probe a reading belongs to is
  // enforced in the domain by assertValidTrigger, not restated here.
  const temperature = `BT ~${Math.round(cue.value ?? 0)}°`;
  if (trigger.kind !== "PHASE_FRACTION") return temperature;

  const percent = Math.round((trigger.fraction.value ?? 0) * 100);
  const phase = PHASE_LABEL[trigger.phase] ?? trigger.phase.toLowerCase();
  return `${temperature} · ${percent}% through ${phase} range`;
};

const BASELINE_LABEL: Record<string, string> = {
  dryEndTempC: "dry end",
  firstCrackTempC: "first crack",
  chargeTempC: "charge",
  developmentSeconds: "development",
};

export const projectRunSheet = (
  // Only the channels. A resolve response carries a machine SNAPSHOT — name,
  // channels, sensors — and the accepted-plan preview projects that rather than
  // re-reading the live machine, so a plan drawn months later shows the columns
  // it was planned against.
  machine: Pick<Machine, "controlChannels">,
  steps: readonly ResolvedStep[],
  cues: readonly ResolvedCue[] = [],
): ProjectedRunSheet => {
  const columns = columnsOf(machine);

  // Named once at the top rather than repeated on every row that leans on
  // them. Deduplicated and ordered as the cues encountered them, so the list
  // reads the way the roast runs.
  const unmeasuredBaselines: string[] = [];
  for (const cue of cues)
    for (const input of cue.inputs)
      if (input.source === "STARTING_GUESS") {
        const label = BASELINE_LABEL[input.name] ?? input.name;
        if (!unmeasuredBaselines.includes(label)) unmeasuredBaselines.push(label);
      }

  return {
    columns,
    unmeasuredBaselines,
    rows: steps.map((step) => {
      // A cue snapshotted at planning time wins, so an old plan renders what it
      // was planned against rather than what today's baselines would produce.
      const cue = cues.find((c) => c.stepId === step.stepId);
      return {
        stepId: step.stepId,
        stage: step.stage,
        condition: cue
          ? describeCue(cue, step.trigger)
          : describeTrigger(step.trigger),
        // A derived cue inherits the weakest baseline it was worked out from, so
        // "BT ~178°" off a guessed dry end says so. A trigger that names its
        // own number carries that number's source; an event carries none.
        conditionSource: cue ? cue.source : triggerSource(step.trigger),
        // MATCHED BY channelId. Never by role, never by position — a step may
        // list its setpoints in any order, and two channels may share a role.
        cells: columns.map((column) => ({
          channelId: column.channelId,
          text: format(
            column,
            step.setpoints.find((sp) => sp.channelId === column.channelId)?.value ?? null,
          ),
        })),
      };
    }),
  };
};

/** Exported for the view, which needs the raw channel for width heuristics. */
export const channelFor = (
  machine: Machine,
  channelId: string,
): MachineControlChannel | undefined =>
  machine.controlChannels.find((c) => c.id === channelId);
