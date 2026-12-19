import type { Observation, RoastRecord, RoastSummary, RunSheetRow } from "../../shared/api/contracts";
import { confirmedTargets } from "./checkpoint-evidence";
import { checkpointTemperatures, preCrackSteps } from "./checkpoint-grid";
import { changedInstructions, reviewedSheet } from "./execution";
import { heldSetting, milestoneOf } from "./run-sheet";

export const observationBT = [130, 150, 165, 175, 185, 195];
const gridBT = checkpointTemperatures({ pattern: "5-058", startC: 130, endC: 198 });

export const real = (r: RoastSummary) => !r.draft && r.realCompleted === true;
export const targets = (r: RoastSummary) => confirmedTargets(r, real(r));

export function sameBatch(a: RoastSummary, b: RoastSummary) {
  if (a.id === b.id) return true;
  if (a.draft || b.draft || !a.roasterId || a.roasterId !== b.roasterId || a.lotId !== b.lotId) return false;
  const slot = a.sheet?.slotId;
  if (slot || b.sheet?.slotId) return !!slot && slot === b.sheet?.slotId;
  // Descriptive legacy view only. No implied calibration.
  return a.chargeGrams != null && a.chargeGrams === b.chargeGrams;
}

function setupIssue(a: RoastSummary, b: RoastSummary) {
  if (!sameBatch(a, b)) {
    if (a.roasterId !== b.roasterId || !a.roasterId) return "Different roaster";
    if (a.lotId !== b.lotId) return "Different lot";
    return "Different batch size";
  }
  if (!a.sheet?.slotId) return "No batch size";
  const m = a.sheet.machine, n = b.sheet?.machine;
  if (!m?.verified || !n?.verified) return "Controls not checked against the roaster";
  if (!m.btProbe || !n.btProbe) return "BT probe name not set on the Roasters page";
  if (m.btProbe !== n.btProbe) return "Different BT probe";
  if (a.sheet.configRevision !== b.sheet?.configRevision) return "Different version of the roaster controls";
  if (m.controls.length !== n.controls.length ||
      !m.controls.every(c => n.controls.some(d => c.id === d.id && c.unit === d.unit))) return "Different controls or units";
  return null;
}

export function compatible(a: RoastSummary, b: RoastSummary) {
  return setupIssue(a, b) === null;
}

/** A conflicting or impossible crossing stays visible for correction, outside calculations. */
export function progression(observations: readonly Observation[], turn?: number | null, drop?: number | null) {
  const times = new Map<number, Set<number>>();
  const estimates = new Map<number, number>();
  for (const o of observations) {
    if (o.crossing !== "RISING" || o.btC == null || o.seconds == null) continue;
    if (o.state === "ESTIMATED") { estimates.set(o.btC, o.seconds); continue; }
    const group = times.get(o.btC) ?? new Set<number>();
    group.add(o.seconds);
    times.set(o.btC, group);
  }
  const valid = new Map<number, number>(), conflicts = new Set<number>();
  for (const [bt, values] of times) {
    const [time] = values;
    if (values.size !== 1 || time == null || time <= (turn ?? 0) || bt <= 0 || (drop != null && time > drop))
      conflicts.add(bt);
    else valid.set(bt, time);
  }
  const ordered = [...valid].sort(([a], [b]) => a - b);
  // Check both sides of each crossing, including non-adjacent inversions.
  let latest = -Infinity, earliest = Infinity;
  for (let i = 0; i < ordered.length; i++) {
    const [a, start] = ordered[i]!, [b, end] = ordered[ordered.length - 1 - i]!;
    if (start <= latest) conflicts.add(a);
    if (end >= earliest) conflicts.add(b);
    latest = Math.max(latest, start);
    earliest = Math.min(earliest, end);
  }
  for (const bt of conflicts) valid.delete(bt);
  // Only the named endpoints contribute. Never fill a missing standard interval.
  function average(fromC: number, toC: number) {
    const start = valid.get(fromC), end = valid.get(toC);
    if (start == null || end == null || end <= start || toC <= fromC) return null;
    return (toC - fromC) * 30 / (end - start);
  }
  return { valid, estimates, conflicts, average };
}

export function trajectory(r: RoastSummary) {
  const e = real(r) ? r.evidence : null;
  return progression(e?.observations ?? [], e?.states.turningPointSeconds === "CONFIRMED" ? r.turningPointSeconds : null,
    e?.states.dropSeconds === "CONFIRMED" ? r.dropSeconds : null);
}

export function gridFor(records: readonly RoastRecord[]) {
  const points = new Set(gridBT);
  for (const r of records) {
    if (r.sheet?.checkpoints) for (const c of checkpointTemperatures(r.sheet.checkpoints)) points.add(c);
    for (const row of [...r.sourceRows, ...r.rows]) if (row.time.kind === "BT") points.add(row.time.c);
    for (const o of r.evidence?.observations ?? []) if (o.crossing === "RISING" && o.btC != null) points.add(o.btC);
  }
  return [...points].sort((a, b) => a - b);
}

export function earlySteps(rows: readonly RunSheetRow[], fc: number | null) {
  const before = preCrackSteps(rows);
  return rows.filter(({ time, id }) => fc != null && before.has(id) &&
    ((time.kind === "BT" && time.c >= fc) || (time.kind === "WINDOW" && time.high >= fc)));
}

/** Effective reviewed instructions only. Never forward-fill sparse observations
 * or place an elapsed cue, window or FC-relative instruction on a BT axis. */
export function controlsAt(r: RoastRecord, c: number) {
  const machine = r.sheet?.machine;
  if (!real(r) || !reviewedSheet(r.evidence) || !machine?.verified || !machine.btProbe || !r.rows.length) return null;
  const t = targets(r);
  if (r.evidence?.weightReview || r.rows.some(row => row.time.kind === "BT" && row.time.probe !== machine.btProbe)) return null;
  if ((t.firstCrackTempC != null && c >= t.firstCrackTempC) || (t.dropTempC != null && c >= t.dropTempC)) return null;
  let last = -1;
  for (const [i, row] of r.rows.entries()) {
    const cue = row.time;
    if (i === 0 && (cue.kind === "CHARGE" || (cue.kind === "CLOCK" && cue.seconds === 0))) { last = i; continue; }
    if (cue.kind !== "BT" || cue.probe !== machine.btProbe) break;
    if (cue.c > c) break;
    if (milestoneOf(row) === "DROP" || milestoneOf(row) === "FIRST_CRACK") return null;
    last = i;
    if (cue.c === c) break;
  }
  if (last < 0) return null;
  const here = r.rows[last]!.time;
  const next = r.rows[last + 1]?.time;
  if (!(here.kind === "BT" && here.c === c) &&
      !(next?.kind === "BT" && next.probe === machine.btProbe && next.c > c) &&
      !((next?.kind === "FC" || (next?.kind === "EVENT" && next.event === "FIRST_CRACK")) && t.firstCrackTempC != null))
    return null;
  return machine.controls.map(ctrl => heldSetting(r.rows, last, ctrl.id));
}

function roastIssue(r: RoastRecord) {
  const e = r.evidence;
  if (!real(r)) return "No finished roast recorded";
  if (!r.planId) return "No linked plan";
  if (e?.mode !== "FOLLOWED") return "Not marked Followed the plan";
  if (e.weightReview) return "Check the plan weight";
  if (!r.rows.length || !r.sourceRows.length) return "Missing plan or roast steps";
  if (e.plannedChargeC == null) return "Charge BT missing from plan";
  if (e.planRevision == null) return "Plan version missing";
  if (changedInstructions(r.sourceRows, r.rows)) return "Changed some steps";
  if (earlySteps(r.rows, targets(r).firstCrackTempC).length) return "FC came early, check steps";
  return setupIssue(r, r);
}

// Compare plan copies without per-copy row IDs or editor display preferences.
function planSteps(r: RoastRecord) {
  return JSON.stringify(r.sourceRows.map(row => [row.time, milestoneOf(row), row.targetC, row.targetSeconds, row.watchFor, row.stage,
    Object.entries(row.settings).filter(([, v]) => v != null).sort(([a], [b]) => a.localeCompare(b))]));
}

/** The same decision drives the column explanation and inclusion in the averages. */
export function repeatReason(first: RoastRecord, other: RoastRecord): string | null {
  const own = roastIssue(other);
  if (own || first === other) return own;
  const blocker = roastIssue(first);
  if (blocker) return first.number + " · " + blocker;
  const setup = setupIssue(first, other);
  if (setup) return setup;
  if (first.sheet?.objective?.key !== other.sheet?.objective?.key) return "Different goal";
  if (first.evidence?.plannedChargeC !== other.evidence?.plannedChargeC) return "Different planned charge BT";
  if (first.evidence?.method !== other.evidence?.method) return "Different roasting method";
  if (first.evidence?.program !== other.evidence?.program) return "Different roaster program";
  if (first.sheet?.maxDropC !== other.sheet?.maxDropC) return "Different drop limit";
  if (first.sheet?.notes !== other.sheet?.notes) return "Different sheet notes";
  return planSteps(first) === planSteps(other) ? null : "Different plan steps";
}

export function repeats(records: readonly RoastRecord[]) {
  const first = records[0];
  return first ? records.filter(r => repeatReason(first, r) === null) : [];
}

export function spread(values: readonly (number | null | undefined)[]) {
  const xs = values.filter((x): x is number => x != null && Number.isFinite(x));
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return { n: xs.length, mean, low: Math.min(...xs), high: Math.max(...xs),
    sd: Math.sqrt(xs.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (xs.length - 1)) };
}

/** The numbers every roast is compared on; each needs marking Exact. */
const CORE: readonly (readonly [string, (r: RoastSummary) => boolean, string])[] = [
  ["First crack BT", r => targets(r).firstCrackTempC != null, "Mark First crack BT as Exact on Edit roast"],
  ["Drying time", r => targets(r).dryEndSeconds != null, "Mark Dry end time as Exact"],
  ["Maillard time", r => targets(r).maillardSeconds != null, "Mark Dry end and First crack times as Exact"],
  ["Development time", r => targets(r).developmentSeconds != null, "Mark First crack and Drop times as Exact"],
  ["Weight loss", r => targets(r).weightLossPct != null, "Mark both weights as Exact"],
];

/** The core numbers a roast is missing as Exact, in the order above. */
export const exactGaps = (r: RoastSummary): string[] => CORE.filter(([, has]) => !has(r)).map(([name]) => name);

/** For each number: how many finished roasts have it Exact, a hint to add it, and the roasts still missing it. */
export function evidenceCounts(records: readonly RoastSummary[]) {
  const rows = records.filter(real);
  const count = (test: (r: RoastSummary) => boolean) => {
    const eligible = rows.filter(test);
    return { n: eligible.length, lots: new Set(eligible.map(r => r.lotId)).size,
      sessions: new Set(eligible.map(r => r.evidence?.session?.id).filter(Boolean)).size };
  };
  const all: [string, (r: RoastSummary) => boolean, string][] = [
    ...CORE.map(([name, has, hint]): [string, (r: RoastSummary) => boolean, string] => [name, has, hint]),
    ["Time at each BT", r => trajectory(r).valid.size > 0, "Fill in Time at each BT"],
    ["Setting changes", r => compatible(r, r) && !!r.evidence?.observations.some(o =>
      o.state === "CONFIRMED" && o.value != null && r.sheet?.machine?.controls.some(c => c.id === o.controlId) &&
      (o.seconds != null || (o.btC != null && o.crossing === "RISING"))), "Add one under Extra readings on Edit roast. The roast needs a batch size."],
    ["Cupping scores", r => r.cuppedOn != null && r.score != null, "Cup the roast"],
  ];
  return all.map(([name, has, hint]) => [name, count(has), hint, rows.filter(r => !has(r))] as const);
}
