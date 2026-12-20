import type { PlanTargets, RoastSummary, RunSheetRow, TargetRange } from "../../shared/api/contracts";
import { confirmedTargets } from "./checkpoint-evidence";
import { reviewedSheet } from "./execution";
import { formatClock } from "./run-sheet";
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

/** The same text for the same value whatever order its keys were saved in. */
const canonical = (value: unknown): string =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`
    : JSON.stringify(value);

type Settings = Readonly<Record<string, number>>;

/** Each step's settings in force, a blank taking the value above, keyed by when the step happens. */
const inForce = (rows: readonly RunSheetRow[]) => {
  const held: Record<string, number> = {};
  return new Map(rows.map((row) => {
    for (const [id, value] of Object.entries(row.settings)) if (value != null) held[id] = value;
    return [canonical(row.time), { time: row.time, settings: { ...held } as Settings }] as const;
  }));
};

const byNumber = new Intl.Collator("en", { numeric: true });

/** Every finished roast of the same coffee, roaster and batch size as this one, oldest first; roasts saved at the same moment go by roast number. */
export const lineRoasts = <R extends RoastSummary>(roast: RoastSummary, roasts: readonly R[]): R[] => {
  const here = lineOf(roast);
  const seen = new Set<string>();
  return roasts.filter((r) => finished(r) && (r.id === roast.id || onLine(r, here)) && !seen.has(r.id) && seen.add(r.id))
    .sort((x, y) => (Date.parse(x.roastedAt) - Date.parse(y.roastedAt)) || byNumber.compare(x.number, y.number));
};

/** One step of a run of roasts, and each roast's settings in force there: "none" where it had no such step, null where its settings were not recorded. */
export interface SettingsStep { time: RunSheetRow["time"]; cells: (Settings | "none" | null)[] }

/** The steps of every roast's sheet side by side, matched by when they happen, in roast order. */
export const settingsSteps = (roasts: readonly WithRows[]): SettingsStep[] => {
  const sheets = roasts.map((r) => (reviewedSheet(r.evidence) && r.rows?.length ? inForce(r.rows) : null));
  // A step only a later sheet has goes after the step before it.
  const order: string[] = [];
  const times = new Map<string, RunSheetRow["time"]>();
  for (const sheet of sheets) {
    if (!sheet) continue;
    let at = -1;
    for (const [key, step] of sheet) {
      const found = order.indexOf(key);
      if (found >= 0) at = found;
      else { order.splice(++at, 0, key); times.set(key, step.time); }
    }
  }
  return order.map((key) => ({ time: times.get(key)!, cells: sheets.map((sheet) => (sheet ? (sheet.get(key)?.settings ?? "none") : null)) }));
};

/** Whether a step's settings differ from the roast before's; never when either was not recorded. */
export const settingsChanged = (before: Settings | "none" | null, after: Settings | "none" | null) =>
  before !== null && after !== null && canonical(before) !== canonical(after);
