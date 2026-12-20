/**
 * Run sheets: times, differences between two sheets, and the fixed sentences
 * that describe those differences.
 *
 * A sheet is a list of rows. Each row has a trigger (time, BT, event or
 * operator cue), a stage, what to watch for, and one
 * setting per machine control. A blank setting holds the previous one.
 *
 * Every sentence here comes from a template in wording.json, rows 351-358.
 * Nothing else may build a sentence about a change.
 */

import type { SheetTrigger } from "../../shared/api/contracts";

/** A control as a run sheet column: the unit shows unless it is a bare level. */
export interface RunSheetColumn extends RunSheetControl {
  unit: string;
}

export type SheetTime = SheetTrigger;
export type TimedCue = Extract<SheetTime, { kind: "CLOCK" | "FC" }>;
export const isTimed = (t: SheetTime): t is TimedCue => t.kind === "CLOCK" || t.kind === "FC";

const CLOCK = /^(\d{1,4}):([0-5]\d)$/;
const FC_PREFIX = /^FC\+/i;

export const parseSheetTime = (text: string): TimedCue | null => {
  const trimmed = text.trim();
  const isFc = FC_PREFIX.test(trimmed);
  const match = CLOCK.exec(isFc ? trimmed.replace(FC_PREFIX, "") : trimmed);
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  return { kind: isFc ? "FC" : "CLOCK", seconds };
};

/**
 * A clock time as it is typed: digits only, with the colon put in before the
 * last two ("520" reads "5:20"). `caret` is where the cursor was; the result
 * says where it goes, after the same digits.
 */
export const typeTime = (text: string, caret: number, maxDigits = 4): { text: string; caret: number } => {
  const digits = text.replace(/\D/g, "").slice(0, maxDigits);
  const out = digits.length <= 2 ? digits : `${digits.slice(0, -2)}:${digits.slice(-2)}`;
  if (caret >= text.length) return { text: out, caret: out.length };
  const before = Math.min(text.slice(0, caret).replace(/\D/g, "").length, digits.length);
  let at = 0;
  for (let seen = 0; seen < before; at += 1) if (/\d/.test(out[at]!)) seen += 1;
  return { text: out, caret: at };
};

export const formatClock = (seconds: number): string => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

export const formatSheetTime = (time: SheetTime): string => {
  switch (time.kind) {
    case "CLOCK": return formatClock(time.seconds);
    case "FC": return `FC+${formatClock(time.seconds)}`;
    case "CHARGE": return "Charge";
    case "BT": return `↑ ${time.c} °C`;
    case "WINDOW": return `${time.low}–${time.high} °C · ${time.action}`;
    case "MANUAL": return time.cue;
    case "EVENT": return ({ TURN: "Turning point", DRY_END: "Dry end", FIRST_CRACK: "First crack" })[time.event] +
      (time.offset ? ` + ${formatClock(time.offset)}` : "");
  }
};

/** Seconds from charge. FC+ times need the real first crack. */
export const resolveSheetTime = (
  time: SheetTime,
  firstCrackSeconds: number | null,
): number | null => {
  if (time.kind === "CLOCK") return time.seconds;
  if (time.kind === "CHARGE") return 0;
  if (firstCrackSeconds === null) return null;
  if (time.kind === "FC") return firstCrackSeconds + time.seconds;
  if (time.kind === "EVENT" && time.event === "FIRST_CRACK") return firstCrackSeconds + time.offset;
  return null;
};

export interface RunSheetControl {
  id: string;
  label: string;
}

export interface RunSheetRow {
  /** Stable across edits, so a row can be matched to the row it came from. */
  id: string;
  /** Parsed once where it is typed; a sheet never holds an unparsed time. */
  time: SheetTime;
  targetC?: number;
  targetSeconds?: number;
  stage: string;
  watchFor: string;
  /** Keyed by control id. Null holds the previous setting. */
  settings: Record<string, number | null>;
  /** Marked by hand; null is marked as no milestone. Absent on older sheets, which go by the stage name. */
  milestone?: SheetMilestone | null;
}

export type RunSheetChange =
  | { kind: "MOVED"; rowId: string; seconds: number | null; was: SheetTime; now: SheetTime }
  /** `was` is null when nothing earlier in the source set this control. */
  | { kind: "SETTING"; rowId: string; controlId: string; was: number | null; now: number }
  | { kind: "SKIPPED"; rowId: string; controlId: string; value: number; time: SheetTime }
  | { kind: "ADDED"; rowId: string; time: SheetTime };

export interface RowDiff {
  row: RunSheetRow;
  status: "SAME" | "CHANGED" | "ADDED";
  /** The source's time, when this row's time differs from it. */
  timeWas: SheetTime | null;
  /** The source's value for each control whose value differs. */
  settingsWas: Record<string, number | null>;
}

export interface RunSheetDiff {
  rows: RowDiff[];
  changes: RunSheetChange[];
}

/** The step at `index` swapped with its neighbour above (-1) or below (1); the same sheet at either end. */
export const moveRow = <T,>(rows: readonly T[], index: number, by: -1 | 1): readonly T[] => {
  const to = index + by;
  if (to < 0 || to >= rows.length) return rows;
  const next = [...rows];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
};

/** The step at `from` dropped above (top) or below (bottom) the step at `onto`; the same sheet when it lands where it was. */
export const dropRow = <T,>(rows: readonly T[], from: number, onto: number, edge: "top" | "bottom"): readonly T[] => {
  const gap = edge === "top" ? onto : onto + 1;
  const to = from < gap ? gap - 1 : gap;
  if (to === from) return rows;
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
};

export type SheetMilestone = "DRY_END" | "FIRST_CRACK" | "DROP";

export const MILESTONE_LABEL: Record<SheetMilestone, string> = { DRY_END: "Dry end", FIRST_CRACK: "First crack", DROP: "Drop" };

const BY_NAME = (Object.keys(MILESTONE_LABEL) as SheetMilestone[]).map((kind) => [kind, MILESTONE_LABEL[kind].toLowerCase()] as const);

/** The milestone a step stands for: its mark, or on a sheet from before marks, its stage name. */
export const milestoneOf = (row: Pick<RunSheetRow, "stage" | "milestone">): SheetMilestone | null =>
  row.milestone !== undefined ? row.milestone : (BY_NAME.find(([, name]) => name === row.stage.trim().toLowerCase())?.[0] ?? null);

/**
 * Marks the step `rowId` as `kind` (or no step, for null) and takes the mark
 * off every other step. Every step comes back marked, so stage names stop counting.
 */
export const markMilestone = <T extends RunSheetRow>(rows: readonly T[], kind: SheetMilestone, rowId: string | null): T[] =>
  rows.map((row) => {
    const was = milestoneOf(row);
    return { ...row, milestone: row.id === rowId ? kind : was === kind ? null : was };
  });

/** Marks one step as a milestone, or with null clears its mark; every other step keeps the one it stands for. */
export const markStep = <T extends RunSheetRow>(rows: readonly T[], rowId: string, kind: SheetMilestone | null): T[] =>
  kind !== null
    ? markMilestone(rows, kind, rowId)
    : rows.map((row) => ({ ...row, milestone: row.id === rowId ? null : milestoneOf(row) }));

/** The stages a roast usually moves through, offered in the stage dropdown after the sheet's own. */
export const COMMON_STAGES = ["Charge", "Turning point", "Drying", "Dry end", "Maillard", "Pre-FC", "First crack", "Development", "Drop"];

/** The stage dropdown: the sheet's own stages in the order they come, then the common ones it does not use yet. */
export const stageOptions = (rows: readonly Pick<RunSheetRow, "stage">[]): string[] => {
  const seen = new Map<string, string>();
  for (const stage of [...rows.map((row) => row.stage), ...COMMON_STAGES]) {
    const trimmed = stage.trim();
    if (trimmed !== "" && !seen.has(trimmed.toLowerCase())) seen.set(trimmed.toLowerCase(), trimmed);
  }
  return [...seen.values()];
};

/**
 * Once a step gets a stage, the blank steps between it and the last step with a stage take that
 * earlier stage: they are still in it. Steps that already have a stage are left alone.
 */
export const fillStagesBefore = <T extends RunSheetRow>(rows: readonly T[], index: number): T[] => {
  if ((rows[index]?.stage.trim() ?? "") === "") return [...rows];
  let from = index - 1;
  while (from >= 0 && rows[from]!.stage.trim() === "") from -= 1;
  if (from < 0 || from === index - 1) return [...rows];
  const stage = rows[from]!.stage;
  return rows.map((row, at) => (at > from && at < index && row.stage.trim() === "" ? { ...row, stage } : row));
};

/**
 * Where a step at `time` goes: after every step at or before it. FC+ times
 * count from the step marked first crack; with no such step, they come after
 * every clock time.
 */
export const insertIndex = (rows: readonly RunSheetRow[], time: SheetTime): number => {
  if (!isTimed(time) || rows.some(row => !isTimed(row.time))) return rows.length;
  const mark = rows.find(row => milestoneOf(row) === "FIRST_CRACK")?.time;
  const crack = mark?.kind === "CLOCK" ? mark.seconds : Number.MAX_SAFE_INTEGER / 2;
  const order = (t: TimedCue) => t.kind === "CLOCK" ? t.seconds : crack + t.seconds;
  const after = rows.findIndex(row => isTimed(row.time) && order(row.time) > order(time));
  return after === -1 ? rows.length : after;
};

/** What each control is set to coming into step `index`: the last value set above it, or null if none is. */
export const heldSettings = (rows: readonly RunSheetRow[], index: number): Record<string, number | null> => {
  const held: Record<string, number | null> = {};
  for (const row of rows.slice(0, index))
    for (const [id, value] of Object.entries(row.settings)) if (value !== null && value !== undefined) held[id] = value;
  return held;
};

export const sameSheetTime = (a: SheetTime, b: SheetTime): boolean =>
  a.kind === b.kind && Object.entries(a).every(([key, value]) => Reflect.get(b, key) === value);

const movedSeconds = (
  from: SheetTime,
  to: SheetTime,
  firstCrackSeconds: number | null,
): number | null => {
  if (isTimed(from) && isTimed(to) && from.kind === to.kind) return to.seconds - from.seconds;
  const a = resolveSheetTime(from, firstCrackSeconds);
  const b = resolveSheetTime(to, firstCrackSeconds);
  return a === null || b === null ? null : b - a;
};

/** The setting in force at a row: its own, or the last one set above it. */
export const heldSetting = (
  rows: readonly RunSheetRow[],
  index: number,
  controlId: string,
): number | null => {
  for (let at = index; at >= 0; at--) {
    const value = rows[at]?.settings[controlId];
    if (value !== null && value !== undefined) return value;
  }
  return null;
};

const skipsOf = (
  row: RunSheetRow,
  controls: readonly RunSheetControl[],
): RunSheetChange[] =>
  controls.flatMap((control) => {
    const value = row.settings[control.id];
    return value === null || value === undefined
      ? []
      : [{ kind: "SKIPPED" as const, rowId: row.id, controlId: control.id, value, time: row.time }];
  });

/**
 * Compares an edited sheet with the sheet it started from (a profile, the
 * machine default or the plan). Rows are matched by id. Changes come out in
 * sheet order; a removed row's skips sit where that row used to be.
 */
export const diffRunSheet = (
  source: readonly RunSheetRow[],
  edited: readonly RunSheetRow[],
  controls: readonly RunSheetControl[],
  options: { firstCrackSeconds?: number | null } = {},
): RunSheetDiff => {
  const firstCrackSeconds = options.firstCrackSeconds ?? null;
  const sourceIndex = new Map(source.map((row, index) => [row.id, index]));
  const keptIds = new Set(edited.map((row) => row.id));
  const rows: RowDiff[] = [];
  const changes: RunSheetChange[] = [];

  const flushRemovedFrom = (start: number) => {
    for (const row of source.slice(start)) {
      if (keptIds.has(row.id)) return;
      changes.push(...skipsOf(row, controls));
    }
  };
  flushRemovedFrom(0);

  for (const row of edited) {
    const index = sourceIndex.get(row.id);
    const was = index === undefined ? undefined : source[index];
    if (index === undefined || was === undefined) {
      rows.push({ row, status: "ADDED", timeWas: null, settingsWas: {} });
      changes.push({ kind: "ADDED", rowId: row.id, time: row.time });
      continue;
    }
    const timeWas = sameSheetTime(was.time, row.time) ? null : was.time;
    if (timeWas !== null)
      changes.push({
        kind: "MOVED",
        rowId: row.id,
        seconds: movedSeconds(was.time, row.time, firstCrackSeconds),
        was: was.time,
        now: row.time,
      });
    const settingsWas: Record<string, number | null> = {};
    for (const control of controls) {
      const before = was.settings[control.id] ?? null;
      const after = row.settings[control.id] ?? null;
      if (before === after) continue;
      // A blank held the setting from an earlier row: that is what it replaced, and writing the same value out is no change.
      const held = before === null ? heldSetting(source, index, control.id) : null;
      if (before === null && held === after) continue;
      settingsWas[control.id] = before;
      if (before === null)
        changes.push({ kind: "SETTING", rowId: row.id, controlId: control.id, was: held, now: after as number });
      else if (after === null)
        changes.push({ kind: "SKIPPED", rowId: row.id, controlId: control.id, value: before, time: was.time });
      else changes.push({ kind: "SETTING", rowId: row.id, controlId: control.id, was: before, now: after });
    }
    const changed = timeWas !== null || Object.keys(settingsWas).length > 0;
    rows.push({ row, status: changed ? "CHANGED" : "SAME", timeWas, settingsWas });
    flushRemovedFrom(index + 1);
  }
  return { rows, changes };
};

const labelOf = (controls: readonly RunSheetControl[], id: string): string =>
  controls.find((control) => control.id === id)?.label ?? id;

const direction = (seconds: number): string => (seconds < 0 ? "earlier" : "later");

/** Template: Moved {n} s {earlier/later} (was {old time} in {source}) */
export const movedLine = (seconds: number, was: SheetTime, source: string): string =>
  `Moved ${Math.abs(seconds)} s ${direction(seconds)} (was ${formatSheetTime(was)} in ${source})`;

/** Template: {Control}: {old} → {new} */
export const settingLine = (control: string, was: string | number, now: string | number): string =>
  `${control}: ${was} → ${now}`;

/** Template: Added (not in {source}) */
export const addedLine = (source: string): string => `Added (not in ${source})`;

/** Template: Skipped (was {Control} {value} at {time}) */
export const skippedLine = (control: string, value: number, time: SheetTime): string =>
  `Skipped (was ${control} ${value} at ${formatSheetTime(time)})`;

/** Template: {n} s {earlier/later} than planned. Null when on time. */
export const milestoneOffsetLine = (actualSeconds: number, plannedSeconds: number): string | null => {
  const seconds = actualSeconds - plannedSeconds;
  return seconds === 0 ? null : `${Math.abs(seconds)} s ${direction(seconds)} than planned`;
};

/** Template: {n} changes vs. {source} */
export const changeCountLine = (count: number, source: string): string =>
  `${count} changes vs. ${source}`;

/** Template: Why: {reason} */
export const whyLine = (reason: string): string => `Why: ${reason}`;

/** The column header the setting template uses for a time it cannot measure. */
const TIME_LABEL = "Time";
/** How the design's tables show an empty value. */
const EMPTY = "—";

export const changeLine = (
  change: RunSheetChange,
  controls: readonly RunSheetControl[],
  source: string,
): string => {
  switch (change.kind) {
    case "MOVED":
      return change.seconds === null
        ? settingLine(TIME_LABEL, formatSheetTime(change.was), formatSheetTime(change.now))
        : movedLine(change.seconds, change.was, source);
    case "SETTING":
      return settingLine(labelOf(controls, change.controlId), change.was ?? EMPTY, change.now);
    case "SKIPPED":
      return skippedLine(labelOf(controls, change.controlId), change.value, change.time);
    case "ADDED":
      return addedLine(source);
  }
};

export const changeLines = (
  changes: readonly RunSheetChange[],
  controls: readonly RunSheetControl[],
  source: string,
): string[] => changes.map((change) => changeLine(change, controls, source));
