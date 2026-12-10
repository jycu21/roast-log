import { formatRange, parseClock, rangeNumbers } from "../../../entities/measurement";
import { BIAS_LABEL } from "../../../entities/roast/batch-profile";
import type { Machine } from "../../../entities/roast/machine";
import type { NumberSourceValue } from "../../../entities/roast/number-source";
import type { ResolvedCue, ResolvedStep } from "../../../entities/roast/resolve-plan";
import {
  projectRunSheet,
  type RunSheetCell,
  type RunSheetColumn,
} from "./run-sheet-columns";
import { actionFor, RUN_SHEET_RULES } from "./run-sheet-actions";
import { CUP_GOAL_META } from "../../../entities/roast/cup-goal";
import type { ResolvedPlan } from "./roast-plan";

/**
 * The run sheet — the plan turned into something you can follow at the machine.
 *
 * A PROJECTION of a resolved plan, not a second place that understands roasting.
 * Every row's stage, condition, source and setpoints come from
 * `projectRunSheet(machine, sequence, cues)`. This file adds the authored action
 * prose, the header, and the plan's own phase windows — nothing else.
 *
 * WHAT THIS FILE USED TO DO, AND MUST NOT DO AGAIN.
 *
 * It carried a seventeen-row literal table with hardcoded `condition` strings,
 * and it manufactured a clock position for every one of them:
 *
 *   preDry(bt)        interpolated an ELAPSED TIME from a bead temperature
 *   maillardAt(f)     converted a PHASE FRACTION into an elapsed-time window
 *   maillardBt(f)     re-derived a temperature the plan had already resolved
 *
 * Sixteen of the seventeen M10 stages fire on cues, not on a clock. Printing
 * "~6:42" beside "45% through Maillard" asserted a schedule the plan never
 * claimed and the machine does not follow. `PHASE_FRACTION(MAILLARD, 0.45)`
 * means 45% of the way through the configured dry-end→first-crack SENSOR span
 * — not 45% of Maillard's elapsed time — and the two are only equal by
 * accident.
 *
 * THERE IS NO ETA COLUMN. The plan's four real windows live in
 * `expectedPhases`, presented as the plan's own targets rather than as a
 * per-step timetable.
 */

export interface RunSheetRow {
  stepId: string;
  stage: string;
  /** The thing to wait for. From the plan's trigger or resolved cue. */
  condition: string;
  /**
   * Where the condition's number came from. Null when there is no number —
   * a roast event fires when it fires.
   */
  conditionSource: NumberSourceValue | null;
  action: string;
  /** One cell per column the MACHINE exposes, in the machine's own order. */
  cells: readonly RunSheetCell[];
}

/** One of the plan's own target windows. Not a step, and not a schedule. */
export interface ExpectedPhase {
  label: string;
  /** "5:15–5:35", "6–7" — as the plan authored it. */
  window: string;
}

export interface ReferenceRoastActuals {
  batch: string;
  lotName: string;
  turningPointSeconds: number | null;
  dryEndSeconds: number | null;
  firstCrackSeconds: number | null;
  dropSeconds: number | null;
  chargeTempC: number | null;
  firstCrackTempC: number | null;
  dropTempC: number | null;
}

export interface RunSheet {
  /** The machine's control channels, ordered by `ordinal`. */
  columns: readonly RunSheetColumn[];
  lotName: string;
  /** "Batch 07 · Standard charge · omni" */
  subtitle: string;
  /** Where the numbers came from, and how much to trust them. */
  derivation: string;
  derivationToneClass: string;
  cue: string;
  /**
   * Baselines the plan leans on that nobody has measured yet.
   *
   * Non-empty means ONE calm banner at the top of the sheet — not a
   * "starting guess" stamp on all seventeen rows. The operator has to
   * understand the uncertainty without the screen becoming noise.
   */
  unmeasuredBaselines: readonly string[];
  expectedPhases: readonly ExpectedPhase[];
  rows: readonly RunSheetRow[];
  rules: readonly string[];
}

export const RUN_SHEET_CUE =
  "Change controls when the condition arrives, not when the clock does.";

export { RUN_SHEET_RULES };

/**
 * A window is worth showing only if the plan actually holds one.
 *
 * Equal bounds collapse to one number. The profile holds a SINGLE charge target
 * per bias, and printing "211–211" would advertise a tolerance nobody set.
 */
const phaseWindow = (range: { low: string; high: string }): string | null => {
  if (range.low && range.low === range.high) return range.low;
  const text = formatRange(range);
  return text && rangeNumbers(range) !== null ? text : (text || null);
};

export function buildRunSheet({
  plan,
  machine,
  sequence,
  cues,
  lotName,
  batch,
  reference,
}: {
  plan: ResolvedPlan;
  /**
   * The machine this sheet is for. Its channels ARE the columns — there is no
   * fixed set, and no role-to-column mapping.
   *
   * Only the channels, so an accepted plan's own machine SNAPSHOT can be passed
   * straight in. A sheet read months later must show the columns the plan was
   * written against, not the ones the machine has been reconfigured to since.
   */
  machine: Pick<Machine, "controlChannels">;
  /**
   * The resolved control sequence. Setpoints are matched to columns by
   * `channelId`, and an explicit null stays "leave this channel alone".
   */
  sequence: readonly ResolvedStep[];
  /**
   * Cues resolved at planning time. A snapshotted cue wins over re-deriving
   * one, so an old plan renders what it was planned against.
   */
  cues?: readonly ResolvedCue[];
  lotName: string;
  /** Absent when the sheet is built from an unsaved plan draft. */
  batch?: string | null;
  /** Display provenance only. It no longer collapses any window. */
  reference?: ReferenceRoastActuals | null;
}): RunSheet {
  const bias = BIAS_LABEL[plan.chargeBias];
  const goal = CUP_GOAL_META[plan.cupGoal].label.toLowerCase();

  // THE PROJECTION. Columns, cells, conditions and their sources all come from
  // the machine and the plan, through the one path a fluid bed and a
  // two-element hybrid also take.
  const projected = projectRunSheet(machine, sequence, cues ?? []);

  // The plan's OWN windows. Four entries, not seventeen — these are targets the
  // plan set, and they are the only times on this sheet that were ever real.
  const expectedPhases: ExpectedPhase[] = [];
  const push = (label: string, range: { low: string; high: string }) => {
    const window = phaseWindow(range);
    if (window) expectedPhases.push({ label, window });
  };
  push("Charge", plan.chargeTempC);
  push("Drying", plan.drying);
  push("Maillard", plan.maillard);
  push("First crack", plan.firstCrackProjected);
  push("Development", plan.development);
  push("ΔBT", plan.deltaBtC);

  return {
    columns: projected.columns,
    lotName: lotName || "Untitled lot",
    subtitle: [batch ? `Batch ${batch}` : null, `${bias} charge`, goal]
      .filter(Boolean)
      .join(" · "),
    derivation: reference
      ? `Built on batch ${reference.batch} · ${reference.lotName}`
      : plan.saved
        ? "Derived from the plan"
        : `Batch profile defaults · ${bias.toLowerCase()} charge — no plan saved`,
    // Brown when it came from a real roast, the resting-status tone when there
    // is no plan at all — enough to communicate evidence without loud badges.
    derivationToneClass: reference
      ? "text-brown"
      : plan.saved
        ? "text-muted"
        : "text-status-resting",
    cue: RUN_SHEET_CUE,
    unmeasuredBaselines: projected.unmeasuredBaselines,
    expectedPhases,
    rows: projected.rows.map((row) => ({
      stepId: row.stepId,
      stage: row.stage,
      condition: row.condition,
      conditionSource: row.conditionSource,
      action: actionFor(row.stepId, row.stage),
      cells: row.cells,
    })),
    rules: RUN_SHEET_RULES,
  };
}

/** Parse a stored m:ss actual, for callers holding the design's string form. */
export const actualSeconds = (value: string | null | undefined): number | null =>
  value == null ? null : (parseClock(value) ?? null);
