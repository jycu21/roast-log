import {
  formatClock,
  formatRange,
  formatSigned,
  parseClock,
  rangeMidSeconds,
  withinNumericRange,
  withinRange,
} from "../../../entities/measurement";
import { EMPTY } from "../../../shared/lib/format";
import { HEAT_TOLERANCE_META } from "../../../entities/green-lot/heat-tolerance";
import { CUP_GOAL_META } from "../../../entities/roast/cup-goal";
import type { RoastExecutionValue } from "../../../entities/roast/execution";
import { weightLossPct } from "./roast-metrics";
import type { ResolvedPlan } from "./roast-plan";

/**
 * The comparison strip — planned versus actual.
 *
 * A ledger row on roast details, under Green in | Roasted out | Weight loss,
 * separated by a 2px top rule. Four cells, brass when good, flag red when out
 * of range.
 *
 * WEIGHT LOSS IS NEVER FLAGGED. It is present as a cross-check only — it is an
 * outcome of the whole roast rather than a target anyone set, and colouring it
 * would imply a judgement the system has not made. The design is explicit
 * about this and it is the one cell that keeps ink/muted colouring regardless.
 *
 * Drying is measured against the MIDPOINT of its target, not against either
 * bound, so a roast anywhere inside the window reads near zero. The ±30 s
 * threshold is what the "Re-check bean hardness" worklist panel counts.
 */

export type StripTone = "good" | "flag" | "muted" | "neutral";

const TONE_CLASS: Record<StripTone, string> = {
  good: "text-brass",
  flag: "text-flag",
  muted: "text-dim",
  neutral: "text-ink",
};

export const stripToneClass = (tone: StripTone): string => TONE_CLASS[tone];

export interface StripCell {
  label: string;
  /** The big mono figure. */
  value: string;
  /** The small line under it. */
  sub: string;
  tone: StripTone;
  subTone: StripTone;
}

export interface StripInput {
  dryEndSeconds?: number | null;
  firstCrackSeconds?: number | null;
  firstCrackTempC?: number | null;
  dropTempC?: number | null;
  greenInGrams?: number | null;
  roastedOutGrams?: number | null;
  execution: RoastExecutionValue;
}

export interface ComparisonStrip {
  cells: readonly StripCell[];
  /** "High heat tolerance · omni · planned" */
  hint: string;
  /** Signed seconds against the drying midpoint. Null when no dry end logged. */
  dryDeltaSeconds: number | null;
  dryWithinTolerance: boolean;
  /** True when the roast is marked STALLED — switches the advisor's variant. */
  stalled: boolean;
}

/** Beyond this, drying reads as a miss. Also the worklist's re-check trigger. */
export const DRY_TOLERANCE_SECONDS = 30;

/** Actual dry end minus the midpoint of the drying target, in whole seconds. */
export function dryDeltaSeconds(
  dryEndSeconds: number | null | undefined,
  plan: ResolvedPlan,
): number | null {
  if (dryEndSeconds == null || dryEndSeconds <= 0) return null;
  const mid = rangeMidSeconds(plan.drying);
  if (mid === undefined) return null;
  return Math.round(dryEndSeconds - mid);
}

/**
 * ΔBT — bead temperature rise across development.
 *
 * A plain difference in °C, NOT a per-minute rate. The project context document
 * describes it as `(drop − FC) ÷ development minutes`; the design markup
 * computes `dropTemp − fcTemp` and the markup is authoritative.
 */
export function deltaBtC(
  firstCrackTempC: number | null | undefined,
  dropTempC: number | null | undefined,
): number | undefined {
  if (firstCrackTempC == null || dropTempC == null) return undefined;
  return dropTempC - firstCrackTempC;
}

export function comparisonStrip(
  roast: StripInput,
  plan: ResolvedPlan,
): ComparisonStrip {
  const delta = dryDeltaSeconds(roast.dryEndSeconds, plan);
  const dryOk = delta !== null && Math.abs(delta) <= DRY_TOLERANCE_SECONDS;

  const fc = roast.firstCrackSeconds;
  const fcLogged = fc != null && fc > 0;
  const fcIn = fcLogged && withinRange(plan.firstCrackProjected, fc);

  const dbt = deltaBtC(roast.firstCrackTempC, roast.dropTempC);
  const dbtIn = dbt !== undefined && withinNumericRange(plan.deltaBtC, dbt);

  const loss = weightLossPct(roast);

  const dryTone: StripTone =
    delta === null ? "muted" : dryOk ? "good" : "flag";
  const fcTone: StripTone = !fcLogged ? "muted" : fcIn ? "good" : "flag";
  const dbtTone: StripTone =
    dbt === undefined ? "muted" : dbtIn ? "good" : "flag";

  const cells: StripCell[] = [
    {
      label: "Drying Δ",
      value: delta === null ? EMPTY : `${formatSigned(delta)} s`,
      sub:
        delta === null
          ? "no dry end logged"
          : dryOk
            ? "within expected"
            : `past ±${DRY_TOLERANCE_SECONDS} s`,
      tone: dryTone,
      subTone: dryTone,
    },
    {
      label: "First crack",
      value: fcLogged ? formatClock(fc) : EMPTY,
      sub: !fcLogged
        ? "not logged"
        : `${fcIn ? "within" : "outside"} ${formatRange(plan.firstCrackProjected)}`,
      tone: fcTone,
      subTone: fcTone,
    },
    {
      label: "ΔBT",
      value: dbt === undefined ? EMPTY : `+${dbt}°`,
      sub: `expected +${formatRange(plan.deltaBtC)}°C`,
      tone: dbtTone,
      subTone: dbtTone,
    },
    {
      // Cross-check only. Never brass, never flagged — see the note above.
      label: "Weight loss",
      value: loss === undefined ? EMPTY : `${loss.toFixed(1)}%`,
      sub: "cross-check",
      tone: "neutral",
      subTone: "muted",
    },
  ];

  return {
    cells,
    hint: [
      `${HEAT_TOLERANCE_META[plan.heatTolerance].label} heat tolerance`,
      CUP_GOAL_META[plan.cupGoal].label.toLowerCase(),
      plan.saved ? "planned" : "lot default",
    ].join(" · "),
    dryDeltaSeconds: delta,
    dryWithinTolerance: dryOk,
    stalled: roast.execution === "STALLED",
  };
}

/** Parse a m:ss field straight into the strip's input shape. */
export const clockOrNull = (value: string | null | undefined): number | null =>
  value == null ? null : (parseClock(value) ?? null);
