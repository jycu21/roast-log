import { describe, expect, it } from "vitest";
import type { RunSheetRow, SheetTrigger } from "../../shared/api/contracts";
import { RunSheetRowSchema } from "../../shared/api/contracts";
import { validateManualSheet } from "./manual-sheet";
import { diffRunSheet, formatSheetTime, resolveSheetTime } from "./run-sheet";

const machine = {
  name: "Test", btProbe: "bean", verified: true,
  controls: [{ id: "roller", name: "Roller", unit: "level", min: 0, max: 100, step: 5, allowed: [60, 70] }],
};
const row = (id: string, time: SheetTrigger, roller: number | null = null): RunSheetRow => ({
  id, time, settings: { roller }, stage: "", watchFor: "BT 150°C", milestone: id === "drop" ? "DROP" : null,
});
const bt = (c: number): SheetTrigger => ({ kind: "BT", c, probe: "bean" });
const start = row("first", bt(135), 60);
const drop = row("drop", { kind: "FC", seconds: 8 });
const check = (...rows: RunSheetRow[]) => validateManualSheet(machine, rows, 192, 208);

describe("manual sheets", () => {
  it("preserves a BT-only sheet and old clock instructions without inferring measurements from text", () => {
    const only = [start, row("second", bt(165)), row("drop", bt(208))];
    expect(check(...only).status).toBe("Executable");
    expect(RunSheetRowSchema.array().parse(only)).toEqual(only);
    expect(resolveSheetTime(start.time, 448)).toBeNull();
    expect(RunSheetRowSchema.safeParse({ ...start, time: { ...start.time, seconds: 0 } }).success).toBe(false);
    const legacy = [row("first", { kind: "CLOCK", seconds: 0 }, 60), drop];
    expect(RunSheetRowSchema.array().parse(legacy)).toEqual(legacy);
    expect(formatSheetTime(drop.time)).toBe("FC+0:08");
    const diff = diffRunSheet(only, [{ ...start, time: bt(140) }, ...only.slice(1)], []);
    expect(diff.changes).toMatchObject([{ kind: "MOVED", seconds: null }]);
  });

  it("validates held and discrete settings, sensor identity, collisions and drop priority", () => {
    expect(check(row("first", bt(135)), drop).errors.join()).toContain("before holding");
    expect(check(row("first", bt(135), 65), drop).errors.join()).toContain("cannot use 65");
    expect(check(start, row("x", { kind: "BT", probe: "ET", c: 170 }), drop).errors.join()).toContain("probe");
    expect(check(start, row("x", bt(135)), drop).errors.join()).toContain("overlapping");
    expect(check(start, row("first", bt(140)), drop).errors.join()).toContain("Duplicate");
    expect(check(start, row("x", { kind: "FC", seconds: 20 }), drop).errors.join()).toContain("comes before an earlier step");
    expect(check(start, drop, row("x", { kind: "FC", seconds: 20 })).errors.join()).toContain("before Drop");
    expect(check(start, row("drop", bt(209))).errors.join()).toContain("hard drop");
    expect(check(start, row("x", { kind: "WINDOW", probe: "bean", low: 150, high: 160, action: "" }), drop).status).toBe("Invalid");
    expect(check(start, row("x", { kind: "CLOCK", seconds: 310 }), row("y", bt(173)), drop).status).toBe("Executable");
    expect(validateManualSheet({ ...machine, verified: false }, [start, drop], 192, 208).status).toBe("Needs review");
  });

  it("keeps events in roast order whether a step is marked or timed from the event", () => {
    const crack = { ...row("fc", bt(196)), milestone: "FIRST_CRACK" as const };
    expect(check(start, crack, row("dry", { kind: "EVENT", event: "DRY_END", offset: 10 }), drop).errors.join()).toContain("roast order");
    const turn = row("turn", { kind: "EVENT", event: "TURN", offset: 30 });
    expect(check(start, row("x", bt(180)), turn, drop).errors.join()).toContain("Turning point");
    expect(check(row("first", { kind: "CHARGE" }, 60), turn, row("x", bt(180)), drop).status).toBe("Executable");
  });
});
