import type { PlanMilestones, RunSheetRow } from "../../../shared/api/contracts";
import { milestoneOf } from "../../../entities/run-sheet/run-sheet";

/** Where the plan expects dry end and first crack along rising BT; null when not set. */
export interface Expected {
  dryEnd: number | null;
  firstCrack: number | null;
}

export type PhaseName = "Drying" | "Maillard" | "Development";

/**
 * The phase a typed stage names; null for any other stage, such as Charge.
 * Dry end and First crack name a moment, not a phase, so they are kept as typed.
 */
export const phaseOfStage = (stage: string): PhaseName | null => {
  const name = stage.trim().toLowerCase();
  if (name.startsWith("dry end")) return null;
  if (name.startsWith("dry")) return "Drying";
  if (name.startsWith("maillard")) return "Maillard";
  if (name.startsWith("dev")) return "Development";
  return null;
};

const isFirstCrack = (row: RunSheetRow) =>
  row.time.kind === "FC" || (row.time.kind === "EVENT" && row.time.event === "FIRST_CRACK") || milestoneOf(row) === "FIRST_CRACK";

/**
 * Where a step sits along rising BT, to place the dividers: its BT, the
 * bottom of a BT range, dry end or first crack where they are expected.
 * Charge, 0:00 and the turning point come first; Drop by time comes last.
 * Null for a step at a time or a cue, which the dividers pass over.
 */
const placeOf = (row: RunSheetRow, expected: Expected): number | null => {
  const t = row.time;
  if (t.kind === "BT") return t.c;
  if (milestoneOf(row) === "DROP") return Infinity;
  if (t.kind === "WINDOW") return t.low;
  if (t.kind === "CHARGE" || (t.kind === "CLOCK" && t.seconds === 0) || (t.kind === "EVENT" && t.event === "TURN")) return -Infinity;
  if (isFirstCrack(row)) return expected.firstCrack ?? Infinity;
  if (t.kind === "EVENT" && t.event === "DRY_END") return expected.dryEnd;
  return null;
};

/**
 * Where the dry end and first crack dividers go in the sheet: each before the
 * first step at or past its BT. One that is not set goes before the first
 * step whose stage names the phase it starts (first crack also before the
 * first FC step or Drop), else at the end. Dry end never comes after first crack.
 */
export const dividers = (rows: readonly RunSheetRow[], expected: Expected): { dryEnd: number; firstCrack: number } => {
  const past = (c: number) => {
    const at = rows.findIndex((row, i) => {
      const place = i === 0 ? null : placeOf(row, expected);
      return place !== null && place >= c;
    });
    return at === -1 ? rows.length : at;
  };
  const named = (phase: PhaseName, also: (row: RunSheetRow) => boolean) => {
    const at = rows.findIndex((row, i) => i > 0 && (phaseOfStage(row.stage) === phase || also(row)));
    return at === -1 ? rows.length : at;
  };
  const firstCrack = expected.firstCrack !== null ? past(expected.firstCrack)
    : named("Development", (row) => isFirstCrack(row) || milestoneOf(row) === "DROP");
  const dryEnd = expected.dryEnd !== null ? past(expected.dryEnd)
    : named("Maillard", (row) => row.time.kind === "EVENT" && row.time.event === "DRY_END");
  return { dryEnd: Math.min(dryEnd, firstCrack), firstCrack };
};

/** The phase each step of the sheet is in, by where the dividers fall. */
export const phaseAt = (index: number, at: { dryEnd: number; firstCrack: number }): PhaseName =>
  index < at.dryEnd ? "Drying" : index < at.firstCrack ? "Maillard" : "Development";

/**
 * The sheet with each step's stage matching the phase it is in: a step whose
 * stage names another phase takes the one it now sits in. Other stages (Charge,
 * Soak, a blank one) are kept.
 */
export const withPhaseStages = <T extends RunSheetRow>(rows: readonly T[], expected: Expected): T[] => {
  const at = dividers(rows, expected);
  return rows.map((row, i) => {
    const own = phaseOfStage(row.stage);
    const phase = phaseAt(i, at);
    if (own === null || own === phase) return row;
    return { ...row, stage: phase };
  });
};

/** The expected BTs as saved, leaving out any not set. */
export const milestonesOf = (expected: Expected): PlanMilestones => ({
  ...(expected.dryEnd === null ? {} : { dryEndC: expected.dryEnd }),
  ...(expected.firstCrack === null ? {} : { firstCrackC: expected.firstCrack }),
});

/** Why a typed expected BT cannot be used, or null. */
export const expectedIssue = (which: keyof Expected, c: number, expected: Expected): string | null => {
  if (!Number.isInteger(c) || c < 1 || c > 299) return "Type a whole number of °C, for example 165.";
  if (which === "dryEnd" && expected.firstCrack !== null && c >= expected.firstCrack)
    return `Dry end comes before first crack, at ${expected.firstCrack} °C.`;
  if (which === "firstCrack" && expected.dryEnd !== null && c <= expected.dryEnd)
    return `First crack comes after dry end, at ${expected.dryEnd} °C.`;
  return null;
};
