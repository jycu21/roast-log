import type { AsRoastedRow, RoastSummary, RunSheetRow } from "../../../shared/api/contracts";
import {
  formatClock,
  milestoneOffsetLine,
  parseSheetTime,
  resolveSheetTime,
  type SheetTime,
} from "../../../entities/run-sheet/run-sheet";

export interface Milestones {
  dryEndSeconds: number | null;
  firstCrackSeconds: number | null;
  dropSeconds: number | null;
}

const STAGES = [
  ["dryEndSeconds", /^dry end$/i],
  ["firstCrackSeconds", /^first crack$/i],
  ["dropSeconds", /^drop$/i],
] as const;

export const milestoneOf = (row: Pick<RunSheetRow, "stage">): keyof Milestones | null =>
  STAGES.find(([, pattern]) => pattern.test(row.stage.trim()))?.[0] ?? null;

/** When the plan expected each milestone, in seconds from charge. FC+ times count from the real first crack. */
export const plannedMilestones = (rows: readonly RunSheetRow[], actualFirstCrack: number | null): Milestones => {
  const at = (key: keyof Milestones) => {
    const row = rows.find((r) => milestoneOf(r) === key);
    return row === undefined ? null : resolveSheetTime(row.time, actualFirstCrack);
  };
  return { dryEndSeconds: at("dryEndSeconds"), firstCrackSeconds: at("firstCrackSeconds"), dropSeconds: at("dropSeconds") };
};

const timeAt = (was: SheetTime, seconds: number, firstCrack: number | null): SheetTime =>
  was.kind === "FC" && firstCrack !== null && seconds >= firstCrack
    ? { kind: "FC", seconds: seconds - firstCrack }
    : { kind: "CLOCK", seconds };

/**
 * A milestone row takes the time the milestone really came, in the row's own
 * kind of time. A milestone arriving early or late is not a change to the sheet.
 */
export const withMilestones = <T extends RunSheetRow>(rows: readonly T[], milestones: Milestones): T[] =>
  rows.map((row) => {
    const key = milestoneOf(row);
    const seconds = key === null ? null : milestones[key];
    return seconds === null ? row : { ...row, time: timeAt(row.time, seconds, milestones.firstCrackSeconds) };
  });

export const asRoasted = (rows: readonly RunSheetRow[]): AsRoastedRow[] => rows.map((row) => ({ ...row, why: "" }));

/** "8:34" → 514. Blank is nothing entered. Undefined when it is not a clock time. */
export const parseClock = (text: string): number | null | undefined => {
  if (text.trim() === "") return null;
  const time = parseSheetTime(text);
  return time?.kind === "CLOCK" ? time.seconds : undefined;
};

export const clockInput = (seconds: number | null): string => (seconds === null ? "" : formatClock(seconds));

/** FC+1:22 · 2 s later than planned, leaving out what is not known. */
export const dropLine = (drop: number | null, firstCrack: number | null, plannedDrop: number | null): string | null => {
  if (drop === null) return null;
  const parts = [
    firstCrack !== null && drop > firstCrack ? `FC+${formatClock(drop - firstCrack)}` : null,
    plannedDrop === null ? null : milestoneOffsetLine(drop, plannedDrop),
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(" · ");
};

/** The number the next recorded roast will get. */
export const nextRoastNumber = (roasts: readonly Pick<RoastSummary, "number">[]): string => {
  const highest = Math.max(0, ...roasts.map((r) => Number(r.number.replace(/^R-/, "")) || 0));
  return `R-${String(highest + 1).padStart(3, "0")}`;
};
