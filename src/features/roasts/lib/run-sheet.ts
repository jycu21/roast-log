import {
  formatClock,
  formatRange,
  parseClock,
  rangeNumbers,
  rangeSeconds,
} from "../../../entities/measurement";
import { BIAS_LABEL } from "../../../entities/roast/batch-profile";
import type { Machine } from "../../../entities/roast/machine";
import type { ResolvedStep } from "../../../entities/roast/resolve-plan";
import {
  projectRunSheet,
  type RunSheetCell,
  type RunSheetColumn,
} from "./run-sheet-columns";
import { CUP_GOAL_META } from "../../../entities/roast/cup-goal";
import type { ResolvedPlan } from "./roast-plan";

/** What a cell shows when the plan holds no number for it. */
const EMPTY_TEXT = "—";

/**
 * The run sheet — the plan turned into something you can follow at the machine.
 *
 * Seventeen stages from preheat to drop, each with a CONDITION to wait for, an
 * ETA, and the three M10 control settings. The cue at the top is the whole
 * point of the document: *change controls when the condition arrives, not when
 * the clock does*. The ETAs are guides, which is why every one is prefixed "~".
 *
 * The heat, air and drum figures are STARTING POINTS, not settings the sheet
 * claims are fixed — they are exactly the things you reach for mid-roast when
 * a condition arrives early or late. Only the times and bead temperatures vary
 * with the plan.
 *
 * TWO MODES.
 *   - No reference roast: times are RANGES straight off the plan's phases.
 *   - A reference roast: times collapse to that roast's ACTUALS, single values,
 *     because you are copying a specific roast rather than aiming at a window.
 *
 * Bead temperatures come from the reference when there is one, otherwise from
 * the most recent roast of the same lot that logged them. With neither, the
 * first-crack row says so rather than inventing a number — see `fcCell`.
 */

/** Bead temperature at dry end. Fixed; the phase is defined by colour, not clock. */
const DRY_END_BT = 165;

/** Turning point when no reference roast supplies one, in seconds. */
const DEFAULT_TURNING_POINT = 55;

export interface RunSheetRow {
  stage: string;
  /** "~5:00–5:20", or "~5:06" against a reference. */
  eta: string;
  /** The thing to wait for: "BT ~165°". */
  condition: string;
  /**
   * One cell per column the MACHINE exposes, in the machine's own order.
   *
   * Not `{ heat, air, drum }`. Those were three of one machine's channels
   * hard-coded into the row, which made a fluid bed with no drum and a hybrid
   * with two energy inputs both unrenderable.
   */
  cells: readonly RunSheetCell[];
}

export interface RunSheetAction {
  stage: string;
  action: string;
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
  /** "Batch 07 · High heat tolerance · omni" */
  subtitle: string;
  /** Where the numbers came from, and how much to trust them. */
  derivation: string;
  derivationToneClass: string;
  cue: string;
  rows: readonly (RunSheetRow & { action: string })[];
  rules: readonly string[];
}

export const RUN_SHEET_CUE =
  "Change controls when the condition arrives, not when the clock does.";

/**
 * NO RATE-OF-RISE TARGET NUMBERS.
 *
 * The old gates (6-7 at dry end, 3.5-4.5 into first crack) contradicted this
 * file's own bead temperatures — 165 to 193 across a 3:05-3:25 Maillard
 * averages 8.6 degrees a minute, and a falling curve cannot start a stretch
 * below its own average. They were also invented: no source anywhere in the
 * design, the spec or this repo.
 *
 * Rate of rise itself is NOT discarded. It stays here as something to READ on
 * one machine, where the roaster can see the curve. What it must not be is an
 * authored target, or a number compared against another machine.
 */
export const RUN_SHEET_RULES: readonly string[] = [
  "Dry end more than 30 s late — hold heat, don't chase it with air.",
  "Momentum collapsing into first crack — bead temperature flattening, cracks slow to start. Hold energy and airflow. Do not cut on schedule.",
  "Climbing hard into first crack — bead temperature still accelerating. Ease energy, raise airflow a step.",
  "Weak, scattered first crack — hold heat 50 for another 20–30 s.",
  "One correction per phase. Wait 20–30 s before you judge it.",
  "Tipping visible — note it. The next roast drops heat tolerance, not this one.",
];

const bounds = (
  range: { low: string; high: string },
  fallback: readonly [number, number],
): readonly [number, number] => rangeSeconds(range) ?? fallback;

const clockRange = (low: number, high: number): string =>
  low === high
    ? formatClock(low)
    : `${formatClock(low)}–${formatClock(high)}`;

export function buildRunSheet({
  plan,
  machine,
  sequence,
  lotName,
  batch,
  reference,
  lastLoggedBeadTemps,
}: {
  plan: ResolvedPlan;
  /**
   * The machine this sheet is for. Its channels ARE the columns — there is no
   * fixed set, and no role-to-column mapping.
   */
  machine: Machine;
  /**
   * The resolved control sequence. Setpoints are matched to columns by
   * `channelId`, and an explicit null stays "leave this channel alone".
   */
  sequence: readonly ResolvedStep[];
  lotName: string;
  /** Absent when the sheet is built from an unsaved plan draft. */
  batch?: string | null;
  reference?: ReferenceRoastActuals | null;
  /**
   * Bead temps from the most recent roast of this lot, used when there is no
   * reference. Null means this lot has never had them logged.
   */
  lastLoggedBeadTemps?: { firstCrackTempC: number; dropTempC: number } | null;
}): RunSheet {
  let [dryLow, dryHigh] = bounds(plan.drying, [300, 320]);
  let [maillardLow, maillardHigh] = bounds(plan.maillard, [185, 205]);
  let [devLow, devHigh] = bounds(plan.development, [75, 90]);
  let fcLow = dryLow + maillardLow;
  let fcHigh = dryHigh + maillardHigh;
  let dropLow = fcLow + devLow;
  let dropHigh = fcHigh + devHigh;
  let turningPoint = DEFAULT_TURNING_POINT;

  const chargeBounds = rangeNumbers(plan.chargeTempC);
  // No fallback table. A plan without a charge target says so rather than
  // borrowing a number from a classification nobody should have been asked for.
  let chargeText = chargeBounds ? `${formatRange(plan.chargeTempC)}°` : EMPTY_TEXT;

  let firstCrackBt = lastLoggedBeadTemps?.firstCrackTempC ?? null;
  let dropBt = lastLoggedBeadTemps?.dropTempC ?? null;

  // A reference roast replaces every window with what actually happened.
  if (reference) {
    const tp = reference.turningPointSeconds;
    const dry = reference.dryEndSeconds;
    const fc = reference.firstCrackSeconds;
    const drop = reference.dropSeconds;
    if (dry != null) dryLow = dryHigh = dry;
    if (fc != null) fcLow = fcHigh = fc;
    if (drop != null) dropLow = dropHigh = drop;
    maillardLow = maillardHigh = fcLow - dryLow;
    devLow = devHigh = dropLow - fcLow;
    if (reference.chargeTempC != null) chargeText = `${reference.chargeTempC}°`;
    firstCrackBt = reference.firstCrackTempC;
    dropBt = reference.dropTempC;
    if (tp != null) turningPoint = tp;
  }

  /** ETA cell. A reference collapses the window to one number. */
  const eta = (low: number, high: number): string =>
    `~${reference ? formatClock(low) : clockRange(low, high)}`;

  /**
   * Interpolate a pre-dry-end stage by bead temperature rather than by clock:
   * the rise from turning point to dry end is roughly linear in BT, so a stage
   * at 120° lands proportionally between them.
   */
  const preDry = (bt: number): [number, number] => {
    const fraction = (bt - 95) / (DRY_END_BT - 95);
    return [
      Math.round(turningPoint + fraction * (dryLow - turningPoint)),
      Math.round(turningPoint + fraction * (dryHigh - turningPoint)),
    ];
  };

  /** Interpolate a Maillard stage as a fraction of the phase. */
  const maillardAt = (fraction: number): [number, number] => [
    Math.round(dryLow + fraction * maillardLow),
    Math.round(dryHigh + fraction * maillardHigh),
  ];

  /** Bead temperature at a fraction through Maillard. */
  const maillardBt = (fraction: number): string =>
    firstCrackBt == null
      ? `~${Math.round(DRY_END_BT + fraction * 28)}°`
      : `~${Math.round(DRY_END_BT + fraction * (firstCrackBt - DRY_END_BT))}°`;

  // With no logged bead temp for this lot, the sheet asks for one instead of
  // guessing — the first roast of a lot is how the number gets established.
  const firstCrackCell =
    firstCrackBt == null
      ? "log it — becomes this lot's number"
      : `BT ${firstCrackBt}°`;
  const dropCell =
    dropBt == null ? `FC + ${formatRange(plan.deltaBtC)}°` : `BT ${dropBt}°`;
  const afterFc = (offset: number): string =>
    firstCrackBt == null ? "after first crack" : `BT ~${firstCrackBt + offset}°`;

  const rows = [
    {
      stage: "Preheat",
      eta: "—",
      condition: "BT 220°",
      stepId: "s1",
      action: "Soak the drum. Do not charge until the reading settles.",
    },
    {
      stage: "Charge",
      eta: "0:00",
      condition: `BT ${chargeText}`,
      stepId: "s2",
      action: "Beans in. Air low so the drum keeps its heat.",
    },
    {
      stage: "End soak",
      eta: `~${clockRange(15, 20)}`,
      condition: "—",
      stepId: "s3",
      action: "Heat to full. This is the only place you go to 100.",
    },
    {
      stage: "Turning point",
      eta: `~${reference ? formatClock(turningPoint) : "0:50–1:00"}`,
      condition: "BT ~95°",
      stepId: "s4",
      action: "Note the low point. Everything below is measured from it.",
    },
    {
      stage: "Rise",
      eta: eta(...preDry(120)),
      condition: "BT ~120°",
      stepId: "s5",
      action: "First air step. Let the curve settle before the next one.",
    },
    {
      stage: "Rise",
      eta: eta(...preDry(137)),
      condition: "BT ~135–140°",
      stepId: "s6",
      action: "Ease heat off the top.",
    },
    {
      stage: "Rise",
      eta: eta(...preDry(150)),
      condition: "BT ~150°",
      stepId: "s7",
      action: "Steady climb. No corrections here.",
    },
    {
      stage: "Rise",
      eta: eta(...preDry(159)),
      condition: "BT ~158–160°",
      stepId: "s8",
      action: "Drying is nearly done — watch the colour turn.",
    },
    {
      stage: "Dry end",
      eta: eta(dryLow, dryHigh),
      condition: `BT ~${DRY_END_BT}°`,
      stepId: "s9",
      action: "Yellow, grassy smell gone. Compare against the plan here.",
    },
    {
      stage: "Early Maillard",
      eta: eta(...maillardAt(0.2)),
      condition: `BT ${maillardBt(0.2)}`,
      stepId: "s10",
      action: "Sugars start. Air up, heat down, one step at a time.",
    },
    {
      stage: "Mid Maillard",
      eta: eta(...maillardAt(0.45)),
      condition: `BT ${maillardBt(0.45)}`,
      stepId: "s11",
      action:
        "RoR easing step by step; BT still climbing. If BT flattens, that's a stall — hold heat, don't cut.",
    },
    {
      stage: "Late Maillard",
      eta: eta(...maillardAt(0.7)),
      condition: `BT ${maillardBt(0.7)}`,
      stepId: "s12",
      action: "Smell shifts to bread. Prepare for first crack.",
    },
    {
      stage: "Approaching FC",
      eta: eta(...maillardAt(0.9)),
      condition: `BT ${maillardBt(0.9)}`,
      stepId: "s13",
      action: "Hold here. Do not cut heat on the clock.",
    },
    {
      stage: "First crack",
      eta: eta(fcLow, fcHigh),
      condition: firstCrackCell,
      stepId: "s14",
      action:
        "Start the development timer at the beginning of sustained first crack; ignore isolated early pops.",
    },
    {
      stage: "FC + 0:20",
      eta: eta(fcLow + 20, fcHigh + 20),
      condition: afterFc(2),
      stepId: "s15",
      action: "Cracks should be running together by now.",
    },
    {
      stage: "FC + 0:50",
      eta: eta(fcLow + 50, fcHigh + 50),
      condition: afterFc(4),
      stepId: "s16",
      action: "Last chance to stretch or shorten development.",
    },
    {
      stage: "Drop",
      eta: eta(dropLow, dropHigh),
      condition: dropCell,
      stepId: "s17",
      action: "Drop and cool hard. Log the numbers off the machine.",
    },
  ];

  const bias = BIAS_LABEL[plan.chargeBias];
  const goal = CUP_GOAL_META[plan.cupGoal].label.toLowerCase();

  // THE PROJECTION. Columns, cells and formatting all come from the machine,
  // through the one path a fluid bed and a two-element hybrid also take.
  const projected = projectRunSheet(machine, sequence);
  const cellsFor = (stepId: string) =>
    projected.rows.find((r) => r.stepId === stepId)?.cells ??
    projected.columns.map((c) => ({ channelId: c.channelId, text: "—" }));

  return {
    columns: projected.columns,
    lotName: lotName || "Untitled lot",
    subtitle: [batch ? `Batch ${batch}` : null, `${bias} charge`, goal]
      .filter(Boolean)
      .join(" · "),
    derivation: reference
      ? `Time and BT guides from batch ${reference.batch} · ${reference.lotName}`
      : plan.saved
        ? "Derived from the plan"
        : `Generic sheet · ${bias.toLowerCase()} charge, omni defaults — no plan saved`,
    // Brass when it came from a real roast, amber when there is no plan at all
    // — the reader should know at a glance how much to trust the times.
    derivationToneClass: reference
      ? "text-brass"
      : plan.saved
        ? "text-muted"
        : "text-status-resting",
    cue: RUN_SHEET_CUE,
    rows: rows.map((row) => ({ ...row, cells: cellsFor(row.stepId) })),
    rules: RUN_SHEET_RULES,
  };
}

/** Parse a stored m:ss actual, for callers holding the design's string form. */
export const actualSeconds = (value: string | null | undefined): number | null =>
  value == null ? null : (parseClock(value) ?? null);
