import type { ChannelUnit, Machine, MachineControlChannel } from "../../../entities/roast/machine";
import type { ResolvedCue, ResolvedStep } from "../../../entities/roast/resolve-plan";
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
  cells: readonly RunSheetCell[];
}

export interface ProjectedRunSheet {
  columns: readonly RunSheetColumn[];
  rows: readonly ProjectedRow[];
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
const columnsOf = (machine: Machine): RunSheetColumn[] =>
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

/** Rounded for the eye. The stored cue keeps its full precision. */
const describeCue = (cue: ResolvedCue): string =>
  cue.kind === "TEMPERATURE"
    ? `BT ~${Math.round(cue.value ?? 0)}°`
    : `first crack + ${cue.seconds?.min}–${cue.seconds?.max}s`;

export const projectRunSheet = (
  machine: Machine,
  steps: readonly ResolvedStep[],
  cues: readonly ResolvedCue[] = [],
): ProjectedRunSheet => {
  const columns = columnsOf(machine);

  return {
    columns,
    rows: steps.map((step) => {
      // A cue snapshotted at planning time wins, so an old plan renders what it
      // was planned against rather than what today's anchors would produce.
      const cue = cues.find((c) => c.stepId === step.stepId);
      return {
        stepId: step.stepId,
        stage: step.stage,
        condition: cue ? describeCue(cue) : describeTrigger(step.trigger),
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
