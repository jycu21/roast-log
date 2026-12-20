import type { PlanTargets, RoastSummary, RunSheetRow, TargetRange } from "../../shared/api/contracts";
import { confirmedTargets } from "./checkpoint-evidence";
import { reviewedSheet } from "./execution";
import { formatClock, formatSheetTime } from "./run-sheet";
import { real } from "./trial";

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

/** One coffee on one roaster at one batch size. */
export interface Line { lotId: string; roasterId: string | null; slotId: string | null; grams: number | null }
export const lineOf = (r: RoastSummary): Line =>
  ({ lotId: r.lotId, roasterId: r.roasterId ?? null, slotId: r.sheet?.slotId ?? null, grams: r.chargeGrams });

/** Same coffee and roaster, and the same batch size slot, or the same weight to the gram when either has no slot. */
const onLine = (r: RoastSummary, line: Line) => {
  if (r.lotId !== line.lotId || !line.roasterId || r.roasterId !== line.roasterId) return false;
  const slot = r.sheet?.slotId;
  if (slot && line.slotId) return slot === line.slotId;
  return r.chargeGrams != null && line.grams != null && Math.round(r.chargeGrams) === Math.round(line.grams);
};

/** The times a roast's Exact dry end, first crack and drop give; rough numbers are left out. */
const exactTimes = (r: RoastSummary): Times => {
  const t = confirmedTargets(r, real(r));
  return { drying: t.dryEndSeconds, maillard: t.maillardSeconds, firstCrack: t.firstCrackSeconds, development: t.developmentSeconds };
};

export interface Seen { low: number; high: number; n: number; closestLow: string; closestHigh: string }

/** What earlier real roasts of this coffee on this roaster at this batch size did, moment by moment, from Exact numbers only. */
export const history = (roasts: readonly RoastSummary[], line: Line): Partial<Record<TargetMoment, Seen>> => {
  const rows = roasts.filter((r) => real(r) && onLine(r, line)).map((r) => [r, exactTimes(r)] as const);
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

/** The same text for the same value whatever order its keys were saved in. */
const canonical = (value: unknown): string =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`
    : JSON.stringify(value);

/** Each step's settings in force, a blank taking the value above, keyed by when the step happens. */
const inForce = (rows: readonly RunSheetRow[]) => {
  const held: Record<string, number> = {};
  return new Map(rows.map((row) => {
    for (const [id, value] of Object.entries(row.settings)) if (value != null) held[id] = value;
    return [canonical(row.time), { time: row.time, settings: canonical(held) }] as const;
  }));
};

/** How many steps differ between two sheets, matched by when they happen, and the first of them; null when either has none. */
const stepsDiffer = (from: readonly RunSheetRow[] | undefined, to: readonly RunSheetRow[] | undefined) => {
  if (!from?.length || !to?.length) return null;
  const a = inForce(from), b = inForce(to);
  // Both sheets' steps in roast order: a step only the later sheet has goes after the step before it.
  const order = [...a.keys()];
  let at = -1;
  for (const key of b.keys()) {
    const found = order.indexOf(key);
    if (found >= 0) at = found;
    else order.splice(++at, 0, key);
  }
  const changed = order.filter((key) => a.get(key)?.settings !== b.get(key)?.settings);
  const first = changed[0];
  return { count: changed.length, first: first === undefined ? null : (b.get(first) ?? a.get(first))!.time };
};

/** What changed between two roasts, and what moved. */
const pairOf = (from: WithRows, to: WithRows): Pair => {
  const recorded = reviewedSheet(from.evidence) && reviewedSheet(to.evidence);
  const steps = recorded ? stepsDiffer(from.rows, to.rows) : null;
  const charge = from.chargeC != null && to.chargeC != null && from.chargeC !== to.chargeC
    ? `Charge ${Math.abs(to.chargeC - from.chargeC)} °C ${to.chargeC > from.chargeC ? "higher" : "lower"}` : null;
  const change = [!recorded ? "Settings not recorded" : steps === null ? null : steps.count === 0 ? "Same settings"
    : `Settings differ on ${steps.count} ${steps.count === 1 ? "step" : "steps"}${steps.first ? `, from ${formatSheetTime(steps.first)}` : ""}`, charge]
    .filter(Boolean).join(" · ") || "No difference recorded";
  const a = momentTimes(from), b = momentTimes(to);
  const moved = [
    ...TARGET_MOMENTS.flatMap(([key, label]) => (a[key] != null && b[key] != null && a[key] !== b[key] ? [`${label} ${signed(b[key]! - a[key]!, "s")}`] : [])),
    ...(from.dropTempC != null && to.dropTempC != null && from.dropTempC !== to.dropTempC ? [`Drop BT ${signed(to.dropTempC - from.dropTempC, "°C")}`] : []),
  ].join(" · ") || "Same times";
  return { from, to, change, moved };
};

const byNumber = new Intl.Collator("en", { numeric: true });

/** The roasts just before and just after this one, same coffee, roaster and batch size; roasts saved at the same moment go by roast number. */
export const neighbours = <R extends RoastSummary>(roast: RoastSummary, roasts: readonly R[]): { before: R | null; after: R | null } => {
  const here = lineOf(roast);
  const line = roasts.filter((r) => finished(r) && (r.id === roast.id || onLine(r, here)))
    .sort((x, y) => (Date.parse(x.roastedAt) - Date.parse(y.roastedAt)) || byNumber.compare(x.number, y.number));
  const at = line.findIndex((r) => r.id === roast.id);
  return at < 0 ? { before: null, after: null } : { before: line[at - 1] ?? null, after: line[at + 1] ?? null };
};

/** This roast next to the one before and the one after it. */
export const relatedPairs = (roast: WithRows, roasts: readonly WithRows[]): Pair[] => {
  const { before, after } = neighbours(roast, roasts);
  return [...(before ? [pairOf(before, roast)] : []), ...(after ? [pairOf(roast, after)] : [])];
};
