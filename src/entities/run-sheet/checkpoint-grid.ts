import { CheckpointGridSchema, type CheckpointGrid } from "../../shared/api/contracts";
import { milestoneOf, type RunSheetRow } from "./run-sheet";

export const PATTERN_LABEL: Record<CheckpointGrid["pattern"], string> = {
  "05": "Every 5 °C",
  "5-058": "Every 5 °C, plus each one ending in 8 after 165 °C",
  "0358": "Ends in 0, 3, 5 or 8",
};

type Bt = Extract<RunSheetRow["time"], { kind: "BT" }>;
export interface Projection<T extends RunSheetRow> {
  rows: T[];
  virtualIds: ReadonlySet<string>;
  passiveIds: ReadonlySet<string>;
  notices: string[];
}

export function checkpointTemperatures(grid: CheckpointGrid): number[] {
  if (!CheckpointGridSchema.safeParse(grid).success) return [];
  const result = [];
  for (let c = grid.startC; c <= grid.endC; c++) {
    // Fixed display convention. This breakpoint is never used as a dry-end marker.
    const digits = grid.pattern === "5-058" ? (c <= 165 ? "05" : "058") : grid.pattern;
    if (digits.includes(String(c % 10))) result.push(c);
  }
  return result;
}

/**
 * Project a plan onto rising BT. Only fill gaps whose order is defined.
 * No virtual cue is a saved intervention, an observed BT or a time estimate.
 */
export function projectCheckpoints(rows: readonly RunSheetRow[], grid: CheckpointGrid | undefined,
  probe: string, limit: number | null): Projection<RunSheetRow>;
export function projectCheckpoints<T extends RunSheetRow>(rows: readonly T[], grid: CheckpointGrid | undefined,
  probe: string, limit: number | null, make: (time: Bt) => T): Projection<T>;
export function projectCheckpoints(rows: readonly RunSheetRow[], grid: CheckpointGrid | undefined,
  probe: string, limit: number | null, make?: (time: Bt) => RunSheetRow): Projection<RunSheetRow> {
  const virtualIds = new Set<string>();
  const passiveIds = new Set<string>();
  const notices: string[] = [];
  const unchanged = { rows: [...rows], virtualIds: new Set<string>(), passiveIds: new Set<string>(), notices };
  if (!grid) return unchanged;
  const points = checkpointTemperatures(grid);
  if (!points.length) {
    notices.push("This range contains no checkpoints for the selected pattern.");
    return unchanged;
  }
  if (!rows.length) {
    notices.push("Add starting settings to show checkpoints.");
    return unchanged;
  }
  const occupied = new Set(rows.map(r => r.id));
  const projected: RunSheetRow[] = [];
  let next = 0;
  let previousC = 0;
  let barrier = false;
  let skipped = 0;
  let ended = false;
  const tail = rows.findLastIndex(({ time: t }) =>
    t.kind !== "FC" && !(t.kind === "EVENT" && t.event === "FIRST_CRACK")) + 1;
  const fillBefore = (upper: number) => {
    while (next < points.length && points[next]! < upper) {
      const c = points[next++]!;
      if (limit !== null && c >= limit) continue;
      if (barrier || !projected.length) { skipped++; continue; }
      const time = { kind: "BT", c, probe } as const;
      let row = make?.(time) ?? { id: "guide-" + c, time, stage: "", watchFor: "", settings: {} };
      while (occupied.has(row.id)) row = { ...row, id: row.id + "-" };
      occupied.add(row.id);
      virtualIds.add(row.id);
      passiveIds.add(row.id);
      projected.push(row);
    }
  };
  for (const [index, row] of rows.entries()) {
    const t = row.time;
    const drop = milestoneOf(row) === "DROP";
    if (ended) { notices.push("Check the steps after drop."); return unchanged; }
    if (t.kind === "BT" || t.kind === "WINDOW") {
      const low = t.kind === "BT" ? t.c : t.low;
      const high = t.kind === "BT" ? t.c : t.high;
      if (t.probe !== probe || !(low > previousC && high >= low)) {
        notices.push("Check the BT probe and rising order to show the grid.");
        return unchanged;
      }
      fillBefore(low);
      // Windows own their entire interval. Never invent intermediate actions.
      // Explicit repeats may become changes when a preceding instruction is edited.
      if (t.kind === "BT" && points[next] === t.c && index > 0 && !milestoneOf(row) &&
          !row.watchFor && !row.stage && row.targetC == null && row.targetSeconds == null &&
          Object.values(row.settings).every(value => value == null))
        passiveIds.add(row.id);
      while (next < points.length && points[next]! <= high) next++;
      previousC = high;
      barrier = false;
    } else if (t.kind === "EVENT" && t.event === "TURN" && t.offset === 0 && previousC === 0) {
      // The turning point itself comes before any rising BT, so guides can follow it.
      // A wait after it (TP+0:30) has no known order against BT, so it stays a barrier.
    } else if (index !== 0 || !(t.kind === "CHARGE" || (t.kind === "CLOCK" && t.seconds === 0))) {
      if (index === tail && !barrier && next < points.length) {
        // For an FC-relative finish the selected range is the pre-FC grid.
        const count = virtualIds.size;
        fillBefore(Infinity);
        if (virtualIds.size > count)
          notices.push("Grid shown before first crack. Skip remaining holds if first crack comes earlier.");
      }
      // A time, operator cue or event cannot be positioned by interpolating BT.
      barrier = true;
    }
    projected.push(row);
    ended = drop;
  }
  if (!ended) fillBefore(Infinity);
  else if (points.slice(next).some(c => limit === null || c < limit))
    notices.push("Grid stops at drop or the last BT before a timed cue.");
  if (skipped) notices.push("Some checkpoints have no clear position. Add a BT step before or after a timed or event cue to place them.");
  if (limit !== null && grid.endC >= limit) notices.push("Automatic holds stop before the hard drop limit.");
  return { rows: projected, virtualIds, passiveIds, notices };
}

/** Editors replace an edited row immutably. Untouched guides never reach the API. */
export function authoredSteps<T extends RunSheetRow>(projection: Projection<T>, edited: T[]): T[] {
  const guides = new Set(projection.rows.filter(row => projection.virtualIds.has(row.id)));
  return edited.filter(row => !guides.has(row));
}

/**
 * Only explicit FC cues establish a boundary. A BT target alone never does.
 * A plan that expects first crack at `firstCrackC` also leaves out steps at or
 * past it: they belong to development and still apply after crack. A recorded
 * roast is judged without it, against the first crack it actually had.
 */
export function preCrackSteps(rows: readonly RunSheetRow[], firstCrackC: number | null = null) {
  const boundary = rows.findIndex(r => r.time.kind === "FC" ||
    (r.time.kind === "EVENT" && r.time.event === "FIRST_CRACK") || milestoneOf(r) === "FIRST_CRACK");
  const ids = new Set<string>();
  for (let i = 0; i < boundary; i++) {
    const row = rows[i]!;
    const low = row.time.kind === "BT" ? row.time.c : row.time.kind === "WINDOW" ? row.time.low : null;
    if (low !== null && milestoneOf(row) !== "DROP" && (firstCrackC === null || low < firstCrackC)) ids.add(row.id);
  }
  return ids;
}
