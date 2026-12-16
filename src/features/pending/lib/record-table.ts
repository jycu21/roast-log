import type { AsRoastedRow, Followed, RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { heldSetting, milestoneOf } from "../../../entities/run-sheet/run-sheet";

/** The BT a step starts at, 0 for the charge, null for a step not started by BT. */
export const btOf = (row: RunSheetRow): number | null =>
  row.time.kind === "BT" ? row.time.c : row.time.kind === "CHARGE" ? 0 : null;

export const isDrop = (row: RunSheetRow) => milestoneOf(row) === "DROP";
export const isCharge = (row: RunSheetRow) => row.time.kind === "CHARGE";
const fixed = (row: RunSheetRow) => isCharge(row) || isDrop(row);

/** What a step's editor shows: the BT and every control as in force at that step. */
export interface StepValues {
  bt: number | null;
  settings: Record<string, number | null>;
}

export const valuesAt = (rows: readonly RunSheetRow[], index: number, controls: readonly RoasterControl[]): StepValues => ({
  bt: btOf(rows[index]!),
  settings: Object.fromEntries(controls.map(c => [c.id, heldSetting(rows, index, c.id)])),
});

/** Charge first, drop last, BT steps rising in between. */
const ordered = (rows: RunSheetRow[]) => [
  ...rows.filter(isCharge),
  ...rows.filter(r => !fixed(r)).sort((a, b) => (btOf(a) ?? 0) - (btOf(b) ?? 0)),
  ...rows.filter(r => isDrop(r) && !isCharge(r)),
];

/**
 * Saves an edited step. A value the step only held from above stays held, so
 * typing a value back to what the table has leaves no change behind.
 */
export const saveStep = (
  table: readonly RunSheetRow[], rows: readonly RunSheetRow[], id: string,
  values: StepValues, controls: readonly RoasterControl[],
): RunSheetRow[] => {
  const index = rows.findIndex(r => r.id === id);
  const row = rows[index]!;
  const own = table.findIndex(r => r.id === id);
  const settings = Object.fromEntries(controls.map(c => {
    const value = values.settings[c.id] ?? null;
    const held = own >= 0
      ? table[own]!.settings[c.id] == null ? heldSetting(table, own, c.id) : undefined
      : index > 0 ? heldSetting(rows, index - 1, c.id) : undefined;
    return [c.id, held !== undefined && value === held ? null : value];
  }));
  const time = row.time.kind === "BT" && values.bt !== null ? { ...row.time, c: values.bt } : row.time;
  return ordered(rows.map(r => r.id === id ? { ...r, time, settings } : r));
};

/** A step under the drop, 2 °C above the last BT step, holding every setting. */
export const addStep = (rows: readonly RunSheetRow[], probe: string): { rows: RunSheetRow[]; id: string } => {
  const last = Math.max(0, ...rows.filter(r => !isDrop(r)).map(r => btOf(r) ?? 0));
  let n = 1;
  while (rows.some(r => r.id === `extra-${n}`)) n++;
  const id = `extra-${n}`;
  const step: RunSheetRow = { id, time: { kind: "BT", probe, c: last + 2 }, stage: "", watchFor: "", settings: {} };
  return { rows: ordered([...rows, step]), id };
};

export const removeStep = (rows: readonly RunSheetRow[], id: string) => rows.filter(r => r.id !== id);

const sameSettings = (a: RunSheetRow, b: RunSheetRow) =>
  [...new Set([...Object.keys(a.settings), ...Object.keys(b.settings)])].every(k => (a.settings[k] ?? null) === (b.settings[k] ?? null));

/** Steps that differ from the table, extra steps included. */
export const changedSteps = (table: readonly RunSheetRow[], rows: readonly RunSheetRow[]): Set<string> => new Set(rows
  .filter(row => {
    const was = table.find(r => r.id === row.id);
    return !was || btOf(was) !== btOf(row) || !sameSettings(was, row);
  })
  .map(r => r.id));

/** Whether a control of a step differs from the table: an extra step differs in every set value. */
export const changedValue = (table: readonly RunSheetRow[], row: RunSheetRow, controlId: string | "bt") => {
  const was = table.find(r => r.id === row.id);
  if (!was) return controlId === "bt" || row.settings[controlId] != null;
  return controlId === "bt" ? btOf(was) !== btOf(row) : (was.settings[controlId] ?? null) !== (row.settings[controlId] ?? null);
};

/** What Save says was followed: the table, or the table with these changes. */
export const followedClaim = (table: readonly RunSheetRow[], rows: readonly RunSheetRow[]): { followed: Followed; rows?: AsRoastedRow[] } =>
  changedSteps(table, rows).size === 0
    ? { followed: "TABLE" }
    : { followed: "CHANGED", rows: rows.map(row => ({ ...row, why: "" })) };

/** Save R-014 · 2 changes */
export const saveLabel = (number: string, changes: number) =>
  changes === 0 ? `Save ${number}` : `Save ${number} · ${changes} ${changes === 1 ? "change" : "changes"}`;
