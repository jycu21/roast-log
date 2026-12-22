import type { RoasterControl, RunSheetRow, SheetTrigger } from "../../../shared/api/contracts";
import { formatClock, milestoneOf, parseSheetTime, type SheetMilestone } from "../../../entities/run-sheet/run-sheet";

/**
 * Plan steps as the plan page shows and edits them. A step is a saved run
 * sheet row. The kinds here only name its trigger in short words; nothing is
 * stored beyond the row itself.
 */
export type StepKind = "CHARGE" | "TP" | "BT" | "FC" | "FC_PLUS" | "DROP" | "CLOCK" | "WINDOW" | "DRY_END" | "CUE";
/** What a Drop step waits for: any trigger but Charge. A saved drop keeps its own. */
export type DropBy = Exclude<StepKind, "DROP" | "CHARGE">;

export const STEP_KIND_LABEL: Record<StepKind, string> = {
  CHARGE: "Charge", TP: "TP · turning point", BT: "Rising BT", FC: "FC · first crack",
  FC_PLUS: "FC+ · time after first crack", DROP: "Drop", CLOCK: "Time from charge", WINDOW: "BT range",
  DRY_END: "Dry end", CUE: "Cue",
};

/** The trigger's own kind, ignoring any Drop mark. */
const triggerKind = (t: SheetTrigger): Exclude<StepKind, "DROP"> => {
  switch (t.kind) {
    case "CHARGE": return "CHARGE";
    case "BT": return "BT";
    case "FC": return "FC_PLUS";
    case "CLOCK": return "CLOCK";
    case "WINDOW": return "WINDOW";
    case "MANUAL": return "CUE";
    case "EVENT": return t.event === "TURN" ? "TP" : t.event === "FIRST_CRACK" ? "FC" : "DRY_END";
  }
};

export const kindOf = (row: Pick<RunSheetRow, "time" | "stage" | "milestone">): StepKind => {
  return milestoneOf(row) === "DROP" ? "DROP" : triggerKind(row.time);
};

const plus = (seconds: number) => (seconds ? `+${formatClock(seconds)}` : "");

/** The trigger in a few characters, as the run sheet shows it. */
export const whenText = (time: SheetTrigger): string => {
  switch (time.kind) {
    case "CHARGE": return "Charge";
    case "BT": return `BT ↑ ${time.c} °C`;
    case "FC": return `FC+${formatClock(time.seconds)}`;
    case "CLOCK": return formatClock(time.seconds);
    case "WINDOW": return `${time.low}–${time.high} °C`;
    case "MANUAL": return time.cue;
    case "EVENT": return ({ TURN: "TP", FIRST_CRACK: "FC", DRY_END: "Dry end" })[time.event] + plus(time.offset);
  }
};

const MARK: Record<SheetMilestone, string> = { DRY_END: "Dry end", FIRST_CRACK: "FC", DROP: "Drop" };

/** The step's label on the run sheet. Drop shows what it drops by. */
export const stepLabel = (row: Pick<RunSheetRow, "time" | "stage" | "milestone">): string => {
  const mark = milestoneOf(row);
  if (mark === "DROP") return `Drop · ${whenText(row.time)}`;
  const own = whenText(row.time);
  return mark && own !== MARK[mark] && row.time.kind !== "EVENT" ? `${own} · ${MARK[mark]}` : own;
};

/** The step's label under the chart, kept short. */
export const axisLabel = (row: Pick<RunSheetRow, "time" | "stage" | "milestone">): string => {
  if (milestoneOf(row) === "DROP") return "Drop";
  const t = row.time;
  switch (t.kind) {
    case "BT": return `${t.c}°`;
    case "FC": return `FC+${formatClock(t.seconds)}`;
    case "WINDOW": return `${t.low}°`;
    case "MANUAL": return "Cue";
    case "EVENT": return t.event === "DRY_END" ? "DE" : whenText(t);
    default: return whenText(t);
  }
};

/** What a screen reader hears for the step. */
export const stepName = (row: Pick<RunSheetRow, "time" | "stage" | "milestone">): string => {
  const t = row.time;
  const own = t.kind === "BT" ? `Rising BT ${t.c} °C` : t.kind === "EVENT" && t.event === "TURN" ? `Turning point${plus(t.offset)}`
    : t.kind === "EVENT" && t.event === "FIRST_CRACK" ? `First crack${plus(t.offset)}` : t.kind === "MANUAL" ? `Cue ${t.cue}` : whenText(t);
  return milestoneOf(row) === "DROP" ? `Drop at ${own}` : own;
};

/** One setting field on the run sheet: a step and a control. */
export const cellKey = (rowId: string, controlId: string) => `${rowId}\u0000${controlId}`;
export const cellRow = (key: string) => key.split("\u0000")[0]!;

const isFirstCrack = (row: RunSheetRow) =>
  row.time.kind === "FC" || (row.time.kind === "EVENT" && row.time.event === "FIRST_CRACK") || milestoneOf(row) === "FIRST_CRACK";

/** Where first crack starts on the sheet: an FC or FC+ step, or a step marked first crack. -1 when none is. */
export const firstCrackIndex = (rows: readonly RunSheetRow[]) => rows.findIndex(isFirstCrack);
const isStart = (row: RunSheetRow) =>
  row.time.kind === "CHARGE" || (row.time.kind === "CLOCK" && row.time.seconds === 0) || (row.time.kind === "EVENT" && row.time.event === "TURN");
const secondsOf = (t: SheetTrigger): number | null => (t.kind === "FC" || t.kind === "CLOCK" ? t.seconds : null);
/** Seconds after first crack: an FC+ time, or the wait after a first crack event. */
const afterCrack = (t: SheetTrigger): number | null =>
  t.kind === "FC" ? t.seconds : t.kind === "EVENT" && t.event === "FIRST_CRACK" ? t.offset : null;
const range = (t: SheetTrigger): [number, number] | null =>
  t.kind === "BT" ? [t.c, t.c] : t.kind === "WINDOW" ? [t.low, t.high] : null;

/**
 * Puts a step where its trigger belongs: Charge first, TP straight after it,
 * BT ↑ in rising order before first crack, FC before the FC+ steps, FC+ and
 * times in order, Drop last. Dry end goes among the BT steps where the plan
 * expects it, given `dryEndC`. Other steps go just before Drop.
 */
export const placeStep = (rows: readonly RunSheetRow[], row: RunSheetRow, dryEndC: number | null = null): RunSheetRow[] => {
  const insert = (at: number) => [...rows.slice(0, at), row, ...rows.slice(at)];
  const drop = rows.findIndex((r) => milestoneOf(r) === "DROP");
  const end = drop === -1 ? rows.length : drop;
  const crack = rows.findIndex(isFirstCrack);
  const beforeCrack = crack === -1 ? end : Math.min(crack, end);
  const afterStart = (limit: number, turnUpTo: number) => {
    let at = 0;
    while (at < limit) {
      const t = rows[at]!.time;
      const turn = t.kind === "EVENT" && t.event === "TURN";
      if (turn ? t.offset > turnUpTo : !isStart(rows[at]!)) break;
      at++;
    }
    return at;
  };
  const t = row.time;
  switch (kindOf(row)) {
    case "CHARGE": return insert(0);
    case "DROP": return insert(rows.length);
    case "TP": return insert(afterStart(end, t.kind === "EVENT" ? t.offset : 0));
    case "BT": case "WINDOW": {
      const low = range(t)![0];
      const below = rows.slice(0, beforeCrack).findLastIndex((r) => (range(r.time)?.[1] ?? Infinity) < low);
      return insert(below === -1 ? afterStart(beforeCrack, Infinity) : below + 1);
    }
    case "FC": case "FC_PLUS": {
      const seconds = afterCrack(t) ?? 0;
      const later = rows.findIndex((r, i) => i < end && (afterCrack(r.time) ?? -1) > seconds);
      if (later !== -1) return insert(later);
      const last = rows.slice(0, end).findLastIndex((r) => afterCrack(r.time) !== null);
      const floor = t.kind === "FC" && crack !== -1 && crack < end ? crack + 1 : 0;
      return insert(Math.max(last === -1 ? end : last + 1, floor));
    }
    case "DRY_END": {
      if (dryEndC === null) return insert(end);
      const above = rows.slice(0, beforeCrack).findIndex((r, i) => i > 0 && (range(r.time)?.[0] ?? -Infinity) >= dryEndC);
      return insert(above === -1 ? beforeCrack : above);
    }
    case "CLOCK": {
      const seconds = secondsOf(t) ?? 0;
      const later = rows.findIndex((r, i) => i < end && r.time.kind === "CLOCK" && r.time.seconds > seconds);
      if (later !== -1) return insert(later);
      const last = rows.slice(0, end).findLastIndex((r) => r.time.kind === "CLOCK");
      return insert(last === -1 ? end : last + 1);
    }
    default: return insert(end);
  }
};

/**
 * Triggers that fire at the same moment share a key: FC+0:30 and first crack
 * with a 0:30 wait, or Charge and 0:00. BT ↑ and windows compare as ranges.
 */
const momentOf = (t: SheetTrigger): string | null => {
  switch (t.kind) {
    case "CHARGE": return "CLOCK:0";
    case "CLOCK": return `CLOCK:${t.seconds}`;
    case "FC": return `FC:${t.seconds}`;
    case "EVENT": return `${t.event === "FIRST_CRACK" ? "FC" : t.event}:${t.offset}`;
    case "MANUAL": return `CUE:${t.cue.trim().toLowerCase()}`;
    default: return null;
  }
};
const overlaps = (a: SheetTrigger, b: SheetTrigger) => {
  const x = range(a), y = range(b);
  if (x && y) return x[0] <= y[1] && y[0] <= x[1];
  const m = momentOf(a);
  return m !== null && m === momentOf(b);
};

/**
 * Why the step cannot go on the sheet next to `rows`, or null. `editing` is
 * the step being changed: if its trigger is unchanged, an older sheet that
 * already has two steps at one moment can still be edited.
 */
export const stepClash = (rows: readonly RunSheetRow[], row: RunSheetRow, editing: string | null): string | null => {
  const others = rows.filter((r) => r.id !== editing);
  const kind = kindOf(row);
  const once: Partial<Record<StepKind, string>> = { CHARGE: "a Charge step", DROP: "a Drop step" };
  if (once[kind] && others.some((r) => kindOf(r) === kind)) return `This plan already has ${once[kind]}. Edit that step instead.`;
  const before = rows.find((r) => r.id === editing);
  if (before && JSON.stringify(before.time) === JSON.stringify(row.time)) return null;
  if (others.some((r) => overlaps(r.time, row.time))) {
    const trigger = row.time.kind === "BT" ? `Rising BT ${row.time.c} °C` : whenText(row.time);
    return `There is already a step at ${trigger}. Edit that step instead.`;
  }
  return null;
};

export interface StepForm {
  kind: StepKind;
  /** BT °C, an m:ss time, or the m:ss after an event. */
  value: string;
  dropBy: DropBy;
  high: string;
  text: string;
}

/** The form for editing a step that is already on the sheet. A Drop keeps its own trigger, whatever it is. */
export const formOf = (row: RunSheetRow | null, kind: StepKind = "BT"): StepForm => {
  const blank: StepForm = { kind, value: "", dropBy: "FC_PLUS", high: "", text: "" };
  if (row === null) return blank;
  const t = row.time;
  const own = triggerKind(t);
  const form: StepForm = { ...blank, kind: kindOf(row), dropBy: own === "CHARGE" ? "CLOCK" : own };
  switch (t.kind) {
    case "BT": return { ...form, value: String(t.c) };
    case "FC": case "CLOCK": return { ...form, value: formatClock(t.seconds) };
    case "WINDOW": return { ...form, value: String(t.low), high: String(t.high), text: t.action };
    case "MANUAL": return { ...form, text: t.cue };
    case "EVENT": return { ...form, value: t.offset ? formatClock(t.offset) : "" };
    case "CHARGE": return { ...form, value: form.kind === "DROP" ? "0:00" : "" };
  }
};

const temperature = (text: string) => (/^\d+(\.\d+)?$/.test(text.trim()) && Number(text) > 0 ? Number(text) : null);
const clock = (text: string) => {
  const time = parseSheetTime(text);
  return time?.kind === "CLOCK" ? time.seconds : null;
};

const BT_HELP = "Enter the bean temperature in °C, for example 142.";
const TIME_HELP = "Use m:ss, for example 1:04.";

/** The trigger the form describes, or what to fix. Only Drop sets a milestone. */
export const timeOf = (form: StepForm, probe: string): { time: SheetTrigger; drop: boolean } | { error: string } => {
  const event = (name: "TURN" | "FIRST_CRACK" | "DRY_END") => {
    if (form.value.trim() === "") return { time: { kind: "EVENT" as const, event: name, offset: 0 }, drop: false };
    const offset = clock(form.value);
    return offset === null ? { error: TIME_HELP } : { time: { kind: "EVENT" as const, event: name, offset }, drop: false };
  };
  const timed = (kind: "FC" | "CLOCK", drop: boolean) => {
    const seconds = clock(form.value);
    return seconds === null ? { error: TIME_HELP } : { time: { kind, seconds }, drop };
  };
  const bt = (drop: boolean) => {
    const c = temperature(form.value);
    return c === null ? { error: BT_HELP } : { time: { kind: "BT" as const, probe, c }, drop };
  };
  switch (form.kind) {
    case "CHARGE": return { time: { kind: "CHARGE" }, drop: false };
    case "TP": return event("TURN");
    case "FC": return event("FIRST_CRACK");
    case "DRY_END": return event("DRY_END");
    case "BT": return bt(false);
    case "FC_PLUS": return timed("FC", false);
    case "CLOCK": return timed("CLOCK", false);
    case "DROP": {
      const own = timeOf({ ...form, kind: form.dropBy }, probe);
      return "error" in own ? own : { time: own.time, drop: true };
    }
    case "WINDOW": {
      const low = temperature(form.value), high = temperature(form.high);
      if (low === null || high === null || high <= low || !form.text.trim()) return { error: "Enter a rising range and what to do in it." };
      return { time: { kind: "WINDOW", probe, low, high, action: form.text.trim() }, drop: false };
    }
    case "CUE": return form.text.trim() ? { time: { kind: "MANUAL", cue: form.text.trim() }, drop: false } : { error: "Describe the cue." };
  }
};

/** Checks a BT trigger against the hard drop limit. Drop may sit on the limit; other steps stay below it. */
export const limitIssue = (time: SheetTrigger, drop: boolean, maxDropC: number | null): string | null => {
  if (maxDropC === null) return null;
  const top = time.kind === "BT" ? time.c : time.kind === "WINDOW" ? time.high : null;
  if (top === null) return null;
  if (drop ? top > maxDropC : top >= maxDropC) return `Keep this below the ${maxDropC} °C drop limit.`;
  return null;
};

/**
 * Adds `by` to one control on every rising-BT step from `fromC` to `toC` that sets it.
 * A kept value (blank) stays kept inside the range; the first blank after the range gets
 * the value it held before written in, so the change ends where the range does.
 * The result stays inside the control's limits, its step size and its allowed values.
 */
export const adjustRange = (
  rows: readonly RunSheetRow[], fromC: number, toC: number,
  control: Pick<RoasterControl, "id" | "min" | "max" | "allowed" | "step">, by: number,
): { rows: readonly RunSheetRow[]; changed: number } => {
  const fit = (value: number) => {
    const base = control.min ?? 0;
    const stepped = control.step > 0 ? base + Math.round((value - base) / control.step) * control.step : value;
    const bounded = Math.min(control.max ?? Infinity, Math.max(control.min ?? -Infinity, stepped));
    return control.allowed ? control.allowed.reduce((a, b) => (Math.abs(b - bounded) < Math.abs(a - bounded) ? b : a)) : bounded;
  };
  let changed = 0;
  // What the control held before the change, and what it holds now.
  let before: number | null = null, now: number | null = null;
  const next = rows.map((row) => {
    const value = row.settings[control.id];
    const inRange = row.time.kind === "BT" && row.time.c >= fromC && row.time.c <= toC;
    if (value == null) {
      if (inRange || before === now) return row;
      now = before;
      return { ...row, settings: { ...row.settings, [control.id]: before } };
    }
    before = value;
    now = inRange ? fit(value + by) : value;
    if (now === value) return row;
    changed += 1;
    return { ...row, settings: { ...row.settings, [control.id]: now } };
  });
  return changed === 0 ? { rows, changed } : { rows: next, changed };
};

/** The step's BT, when it starts at one. A Drop step at a BT counts: nothing goes past it. */
export const btOfStep = (row: Pick<RunSheetRow, "time">): number | null => (row.time.kind === "BT" ? row.time.c : null);

/** The whole degree halfway between two BTs, or null when there is none between them. */
export const halfway = (low: number | null, high: number | null): number | null => {
  if (low === null || high === null) return null;
  const mid = Math.round((low + high) / 2);
  return mid > low && mid < high ? mid : null;
};

/**
 * Where a step goes in the sheet when its BT changes: before the first BT
 * step above it, else after the last BT step. "taken" when another step
 * already starts at that BT.
 */
export const moveToBt = <T extends RunSheetRow>(rows: readonly T[], id: string, c: number): T[] | "taken" => {
  const row = rows.find((r) => r.id === id);
  if (!row || row.time.kind !== "BT") return [...rows];
  if (rows.some((r) => r.id !== id && r.time.kind === "BT" && r.time.c === c)) return "taken";
  const moved = { ...row, time: { ...row.time, c } } as T;
  const rest = rows.filter((r) => r.id !== id);
  const above = rest.findIndex((r, i) => i > 0 && r.time.kind === "BT" && r.time.c > c);
  const lastBelow = rest.reduce((at, r, i) => (r.time.kind === "BT" && r.time.c < c ? i : at), -1);
  const at = above >= 0 ? above : lastBelow >= 0 ? lastBelow + 1 : rows.indexOf(row);
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
};
