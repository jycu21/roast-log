import type { PlanTargets, RoastSummary, RunSheetRow, TargetRange } from "../../shared/api/contracts";
import { formatClock, formatSheetTime } from "./run-sheet";

export type TargetMoment = keyof PlanTargets;
export const TARGET_MOMENTS: readonly (readonly [TargetMoment, string])[] = [
  ["drying", "Drying"], ["maillard", "Maillard"], ["firstCrack", "First crack"], ["development", "Development"],
];

type Times = Record<TargetMoment, number | null>;

/** The times a roast's recorded dry end, first crack and drop give, when they are in order. */
export const momentTimes = (r: Pick<RoastSummary, "dryEndSeconds" | "firstCrackSeconds" | "dropSeconds" | "dryEndConflict">): Times => {
  const positive = (v: number | null | undefined) => (v != null && v > 0 ? v : null);
  const dry = r.dryEndConflict ? null : positive(r.dryEndSeconds), fc = positive(r.firstCrackSeconds), drop = positive(r.dropSeconds);
  const ordered = (dry == null || fc == null || dry < fc) && (drop == null || ((fc == null || fc < drop) && (dry == null || dry < drop)));
  if (!ordered) return { drying: null, maillard: null, firstCrack: null, development: null };
  return {
    drying: dry, firstCrack: fc,
    maillard: dry != null && fc != null ? fc - dry : null,
    development: fc != null && drop != null ? drop - fc : null,
  };
};

export const rangeText = (range: TargetRange) => (range.low === range.high ? formatClock(range.low) : `${formatClock(range.low)}–${formatClock(range.high)}`);

export const againstTarget = (range: TargetRange, actual: number | null): string =>
  actual === null ? "Not recorded"
    : actual < range.low ? `${range.low - actual} s short`
    : actual > range.high ? `${actual - range.high} s over` : "Inside";

const finished = (r: RoastSummary) => !r.draft;
const sameBatch = (r: RoastSummary, lotId: string, grams: number | null) => r.lotId === lotId && r.chargeGrams === grams;

export interface Seen { low: number; high: number; n: number; closestLow: string; closestHigh: string }

/** What earlier finished roasts of this coffee at this batch size did, moment by moment. */
export const history = (roasts: readonly RoastSummary[], lotId: string, grams: number | null): Partial<Record<TargetMoment, Seen>> => {
  const rows = roasts.filter((r) => finished(r) && sameBatch(r, lotId, grams)).map((r) => [r, momentTimes(r)] as const);
  const out: Partial<Record<TargetMoment, Seen>> = {};
  for (const [key] of TARGET_MOMENTS) {
    const known = rows.flatMap(([r, t]) => (t[key] === null ? [] : [[r.number, t[key]!] as const]));
    if (known.length === 0) continue;
    const low = known.reduce((a, b) => (b[1] < a[1] ? b : a)), high = known.reduce((a, b) => (b[1] > a[1] ? b : a));
    out[key] = { low: low[1], high: high[1], n: known.length, closestLow: low[0], closestHigh: high[0] };
  }
  return out;
};

/** A warning when a whole target sits above or below every earlier roast. */
export const outsideHistory = (label: string, range: TargetRange, seen: Seen | undefined): string | null => {
  if (seen === undefined) return null;
  if (range.low > seen.high)
    return `${label} target is ${range.low - seen.high}–${range.high - seen.high} s above anything this coffee has done. The closest was ${seen.closestHigh} at ${formatClock(seen.high)}.`;
  if (range.high < seen.low)
    return `${label} target is ${seen.low - range.high}–${seen.low - range.low} s below anything this coffee has done. The closest was ${seen.closestLow} at ${formatClock(seen.low)}.`;
  return null;
};

/** A roast with its steps when they were loaded; a summary alone has none. */
type WithRows = RoastSummary & { rows?: readonly RunSheetRow[] };
export interface Pair { from: WithRows; to: WithRows; change: string; moved: string }

const signed = (n: number, unit: string) => `${n > 0 ? "+" : "−"}${Math.abs(n)} ${unit}`;

/** Each step's settings in force, a blank taking the value above, keyed by when the step happens. */
const inForce = (rows: readonly RunSheetRow[]) => {
  const held: Record<string, number | null> = {};
  return new Map(rows.map((row) => {
    for (const [id, value] of Object.entries(row.settings)) if (value != null) held[id] = value;
    return [JSON.stringify(row.time), { time: row.time, settings: { ...held } }] as const;
  }));
};

/** How many steps differ between two sheets, matched by when they happen; null when either has none. */
const stepsDiffer = (from: readonly RunSheetRow[] | undefined, to: readonly RunSheetRow[] | undefined) => {
  if (!from?.length || !to?.length) return null;
  const a = inForce(from), b = inForce(to);
  const differ = [...b.entries()].filter(([key, step]) => JSON.stringify(a.get(key)?.settings) !== JSON.stringify(step.settings));
  const gone = [...a.keys()].filter((key) => !b.has(key)).length;
  return { count: differ.length + gone, first: differ[0]?.[1].time ?? null };
};

/** What changed between two roasts, and what moved. */
const pairOf = (from: WithRows, to: WithRows): Pair => {
  const steps = stepsDiffer(from.rows, to.rows);
  const charge = from.chargeC != null && to.chargeC != null && from.chargeC !== to.chargeC
    ? `Charge ${Math.abs(to.chargeC - from.chargeC)} °C ${to.chargeC > from.chargeC ? "higher" : "lower"}` : null;
  const change = [steps === null ? null : steps.count === 0 ? "Same settings"
    : `Settings differ on ${steps.count} ${steps.count === 1 ? "step" : "steps"}${steps.first ? `, from ${formatSheetTime(steps.first)}` : ""}`, charge]
    .filter(Boolean).join(" · ") || "No difference recorded";
  const a = momentTimes(from), b = momentTimes(to);
  const moved = [
    ...TARGET_MOMENTS.flatMap(([key, label]) => (a[key] != null && b[key] != null && a[key] !== b[key] ? [`${label} ${signed(b[key]! - a[key]!, "s")}`] : [])),
    ...(from.dropTempC != null && to.dropTempC != null && from.dropTempC !== to.dropTempC ? [`Drop BT ${signed(to.dropTempC - from.dropTempC, "°C")}`] : []),
  ].join(" · ") || "Same times";
  return { from, to, change, moved };
};

/** The roasts just before and just after this one, same coffee and batch size. */
export const neighbours = <R extends RoastSummary>(roast: RoastSummary, roasts: readonly R[]): { before: R | null; after: R | null } => {
  const line = roasts.filter((r) => finished(r) && sameBatch(r, roast.lotId, roast.chargeGrams))
    .sort((x, y) => Date.parse(x.roastedAt) - Date.parse(y.roastedAt));
  const at = line.findIndex((r) => r.id === roast.id);
  return at < 0 ? { before: null, after: null } : { before: line[at - 1] ?? null, after: line[at + 1] ?? null };
};

/** This roast next to the one before and the one after it. */
export const relatedPairs = (roast: WithRows, roasts: readonly WithRows[]): Pair[] => {
  const { before, after } = neighbours(roast, roasts);
  return [...(before ? [pairOf(before, roast)] : []), ...(after ? [pairOf(roast, after)] : [])];
};
