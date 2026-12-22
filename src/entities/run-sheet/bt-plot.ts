import type { RunSheetRow } from "../../shared/api/contracts";
import { formatClock, milestoneOf } from "./run-sheet";

export interface Phase {
  name: "Drying" | "Maillard" | "Dev";
  seconds: number;
  share: number;
}

/** Drying to dry end, Maillard to first crack, development to drop. Empty until all three are known. */
export const phases = (dryEnd: number | null, firstCrack: number | null, drop: number | null): Phase[] => {
  if (dryEnd === null || firstCrack === null || drop === null || !(dryEnd < firstCrack && firstCrack < drop)) return [];
  return [
    { name: "Drying" as const, seconds: dryEnd },
    { name: "Maillard" as const, seconds: firstCrack - dryEnd },
    { name: "Dev" as const, seconds: drop - firstCrack },
  ].map((phase) => ({ ...phase, share: phase.seconds / drop }));
};

/** A phase along BT on the plan: its time, when the roast it starts from ran it, or only its name. */
export type BandPhase = Pick<Phase, "name"> & { seconds: number | null };

export const phaseLabel = (phase: BandPhase): string => (phase.seconds === null ? phase.name : `${phase.name} ${formatClock(phase.seconds)}`);

export interface BtStep {
  /** Null for charge, which comes before BT starts rising. */
  c: number | null;
  settings: Record<string, number | null>;
}

/** The BT a roast reached at its turning point, dry end, first crack and drop, where known. */
export interface BtPlaces {
  turn: number | null;
  dryEnd: number | null;
  firstCrack: number | null;
  drop: number | null;
}

export interface PlottedStep extends BtStep {
  id: string;
}

/**
 * A plan's steps along rising BT, for the chart on the plan page. Unlike a
 * recorded roast, a plan often ends on a Drop step at a time after first
 * crack, and may turn at TP: those sit at the BT the starting roast reached
 * them, when it is known. A step with no BT to sit at is left off the chart,
 * its settings carried to the next step that has one. Null unless the sheet
 * starts with charge.
 */
export const plotSteps = (rows: readonly RunSheetRow[], controlIds: readonly string[], places: BtPlaces):
  { steps: PlottedStep[]; skipped: number } | null => {
  const [first] = rows;
  if (!first || !(first.time.kind === "CHARGE" || (first.time.kind === "CLOCK" && first.time.seconds === 0))) return null;
  const held: Record<string, number | null> = Object.fromEntries(controlIds.map((id) => [id, null]));
  const steps: PlottedStep[] = [];
  let skipped = 0;
  let last = -Infinity;
  const placeOf = (row: RunSheetRow): number | null => {
    if (milestoneOf(row) === "DROP") return row.time.kind === "BT" ? row.time.c : places.drop;
    const t = row.time;
    if (t.kind === "BT") return t.c;
    if (t.kind === "EVENT" && t.offset === 0) return t.event === "TURN" ? places.turn : t.event === "DRY_END" ? places.dryEnd : places.firstCrack;
    return null;
  };
  for (const [index, row] of rows.entries()) {
    for (const id of controlIds) {
      const value = row.settings[id];
      if (value !== null && value !== undefined) held[id] = value;
    }
    if (index === 0) { steps.push({ id: row.id, c: null, settings: { ...held } }); continue; }
    const c = placeOf(row);
    if (c === null || c <= last) { skipped += 1; continue; }
    last = c;
    steps.push({ id: row.id, c, settings: { ...held } });
  }
  return { steps, skipped };
};
