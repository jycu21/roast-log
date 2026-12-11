import type { Cupping, RoastRecord, RunSheetRow } from "../../../shared/api/contracts";
import {
  changeLine,
  diffRunSheet,
  formatClock,
  resolveSheetTime,
  type RunSheetControl,
  type SheetTime,
} from "../../../entities/run-sheet/run-sheet";
import { shortDay } from "../../../entities/roast-log/display";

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

export const phaseLabel = (phase: Phase): string => `${phase.name} ${formatClock(phase.seconds)}`;

export interface Step {
  from: number;
  value: number;
}

/** When each setting of one control took hold, in seconds from charge. A blank holds the one before. */
export const settingSteps = (rows: readonly RunSheetRow[], controlId: string, firstCrack: number | null): Step[] => {
  const steps: Step[] = [];
  for (const row of rows) {
    const value = row.settings[controlId];
    const at = resolveSheetTime(row.time, firstCrack);
    if (value === null || value === undefined || at === null) continue;
    if (steps.at(-1)?.value === value) continue;
    steps.push({ from: at, value });
  }
  return steps.sort((a, b) => a.from - b.from);
};

/** The setting in force at a moment. */
export const settingAt = (steps: readonly Step[], seconds: number): number | null =>
  [...steps].reverse().find((step) => step.from <= seconds)?.value ?? null;

export interface Deviation {
  /** Clock time from charge, or the sheet time when first crack is unknown. */
  time: string;
  seconds: number | null;
  controlId: string | null;
  line: string;
  why: string;
}

const clockOf = (time: SheetTime, firstCrack: number | null) => {
  const seconds = resolveSheetTime(time, firstCrack);
  return { seconds, time: seconds === null ? (time.kind === "FC" ? `FC+${formatClock(time.seconds)}` : formatClock(time.seconds)) : formatClock(seconds) };
};

/** How the roast differed from the sheet it started from, each with the reason typed for its row. */
export const deviations = (roast: Pick<RoastRecord, "sourceKind" | "sourceRows" | "rows" | "firstCrackSeconds">, controls: readonly RunSheetControl[]): Deviation[] => {
  if (roast.sourceKind === null || roast.sourceKind === "BLANK") return [];
  const word = roast.sourceKind === "PLAN" ? "plan" : roast.sourceKind === "PROFILE" ? "profile" : "machine default";
  const diff = diffRunSheet(roast.sourceRows, roast.rows, controls, { firstCrackSeconds: roast.firstCrackSeconds });
  return diff.changes.map((change) => {
    const row = roast.rows.find((r) => r.id === change.rowId);
    const source = roast.sourceRows.find((r) => r.id === change.rowId);
    const time = change.kind === "SKIPPED" || change.kind === "ADDED" ? change.time : change.kind === "MOVED" ? change.now : (row ?? source)!.time;
    return {
      ...clockOf(time, roast.firstCrackSeconds),
      controlId: change.kind === "SETTING" || change.kind === "SKIPPED" ? change.controlId : null,
      line: changeLine(change, controls, word),
      why: row?.why ?? "",
    };
  });
};

const TASTES = { SWEET: "Sweet", SOUR: "Sour", SALTY: "Salty", BITTER: "Bitter", UMAMI: "Umami" } as const;
const VERDICTS = { TOO_LIGHT: "Too light", SLIGHTLY_LIGHT: "Slightly light", RIGHT: "Right", SLIGHTLY_DARK: "Slightly dark", TOO_DARK: "Too dark" } as const;

export const verdictLabel = (verdict: NonNullable<Cupping["verdict"]>): string => VERDICTS[verdict];

/** The cupping's picks as chips: main tastes, flavour wheel families, and the roast verdict. */
export const tastingChips = (cupping: Pick<Cupping, "mainTastes" | "aroma" | "flavour" | "verdict">): string[] => [
  ...new Set([
    ...cupping.mainTastes.map((taste) => TASTES[taste]),
    ...[...cupping.aroma, ...cupping.flavour].flatMap((note) => (note.family === null ? [] : [note.family])),
  ]),
  ...(cupping.verdict === null ? [] : [`Roast: ${verdictLabel(cupping.verdict).toLowerCase()}`]),
];

/** Template: Cupped {date} · {n} days rest */
export const cuppedLine = (cuppedOn: string, restDays: number | null): string =>
  restDays === null ? `Cupped ${shortDay(cuppedOn)}` : `Cupped ${shortDay(cuppedOn)} · ${restDays} days rest`;


/** The chart runs to the next whole minute after the last thing on it. */
/** The latest moment a step can be placed at; null when none can. FC+ steps need the first crack time. */
export const lastStepSeconds = (rows: readonly RunSheetRow[], firstCrack: number | null): number | null => {
  const times = rows.map((row) => resolveSheetTime(row.time, firstCrack)).filter((s): s is number => s !== null);
  return times.length === 0 ? null : Math.max(...times);
};

/** FC+ steps the chart cannot place, because the roast has no first crack time. */
export const unplacedSteps = (rows: readonly RunSheetRow[], firstCrack: number | null): number =>
  rows.filter((row) => resolveSheetTime(row.time, firstCrack) === null).length;

export const chartEnd = (seconds: readonly (number | null)[]): number =>
  Math.max(60, Math.ceil(Math.max(0, ...seconds.filter((s): s is number => s !== null)) / 60) * 60);
