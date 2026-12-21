import { describe, expect, it } from "vitest";
import type { RunSheetRow } from "../../../shared/api/contracts";
import { adjustRange, axisLabel, formOf, halfway, kindOf, limitIssue, moveToBt, placeStep, stepClash, stepLabel, timeOf, type StepForm } from "./steps";

const row = (id: string, time: RunSheetRow["time"], extra: Partial<RunSheetRow> = {}): RunSheetRow =>
  ({ id, time, stage: "", watchFor: "", settings: {}, ...extra });
const charge = row("charge", { kind: "CHARGE" });
const tp = row("tp", { kind: "EVENT", event: "TURN", offset: 0 });
const bt = (c: number) => row(`b${c}`, { kind: "BT", probe: "BT", c });
const fc = row("fc", { kind: "EVENT", event: "FIRST_CRACK", offset: 0 });
const plus = (s: number) => row(`f${s}`, { kind: "FC", seconds: s });
const drop = row("drop", { kind: "FC", seconds: 90 }, { milestone: "DROP" });
const ids = (rows: RunSheetRow[]) => rows.map((r) => r.id);
const form = (patch: Partial<StepForm>): StepForm => ({ kind: "BT", value: "", dropBy: "FC_PLUS", high: "", text: "", ...patch });

describe("plan steps", () => {
  it("names each trigger in short words", () => {
    expect([charge, tp, bt(135), fc, plus(20), drop].map(stepLabel)).toEqual(["Charge", "TP", "BT ↑ 135 °C", "FC", "FC+0:20", "Drop · FC+1:30"]);
    expect([charge, tp, bt(135), fc, plus(20), drop].map(axisLabel)).toEqual(["Charge", "TP", "135°", "FC", "FC+0:20", "Drop"]);
    // Older sheets: a time marked first crack, a window and a cue keep their own trigger.
    expect(stepLabel(row("t", { kind: "CLOCK", seconds: 516 }, { stage: "First crack" }))).toBe("8:36 · FC");
    expect(kindOf(row("w", { kind: "WINDOW", probe: "BT", low: 168, high: 174, action: "Watch" }))).toBe("WINDOW");
    expect(kindOf(row("m", { kind: "MANUAL", cue: "Smell" }))).toBe("CUE");
    expect(kindOf(row("d", { kind: "BT", probe: "BT", c: 205 }, { stage: "Drop" }))).toBe("DROP");
  });

  it("puts a turning point straight after charge and BT ↑ in rising order before first crack", () => {
    const sheet = [charge, bt(150), bt(170), fc, plus(30), drop];
    expect(ids(placeStep(sheet, tp))).toEqual(["charge", "tp", "b150", "b170", "fc", "f30", "drop"]);
    expect(ids(placeStep([charge, tp, bt(150)], bt(128)))).toEqual(["charge", "tp", "b128", "b150"]);
    expect(ids(placeStep(sheet, bt(160)))).toEqual(["charge", "b150", "b160", "b170", "fc", "f30", "drop"]);
    expect(ids(placeStep(sheet, bt(190)))).toEqual(["charge", "b150", "b170", "b190", "fc", "f30", "drop"]);
    expect(ids(placeStep([charge, bt(150), drop], fc))).toEqual(["charge", "b150", "fc", "drop"]);
  });

  it("orders FC+ and time steps by time, keeps Drop last and Charge first", () => {
    const sheet = [charge, fc, plus(30), drop];
    expect(ids(placeStep(sheet, plus(10)))).toEqual(["charge", "fc", "f10", "f30", "drop"]);
    expect(ids(placeStep(sheet, plus(60)))).toEqual(["charge", "fc", "f30", "f60", "drop"]);
    expect(ids(placeStep([bt(150)], charge))).toEqual(["charge", "b150"]);
    expect(ids(placeStep([charge, bt(150)], drop))).toEqual(["charge", "b150", "drop"]);
    const clock = (s: number) => row(`c${s}`, { kind: "CLOCK", seconds: s });
    expect(ids(placeStep([clock(0), clock(300), clock(500)], clock(400)))).toEqual(["c0", "c300", "c400", "c500"]);
  });

  it("refuses a step that would land on another one, instead of overwriting it", () => {
    const sheet = [charge, tp, bt(150), fc, plus(30), drop];
    expect(stepClash(sheet, { ...bt(150), id: "new" }, null)).toBe("There is already a step at Rising BT 150 °C. Edit that step instead.");
    expect(stepClash(sheet, { ...plus(30), id: "new" }, null)).toMatch(/FC\+0:30/);
    expect(stepClash(sheet, { ...tp, id: "new" }, null)).toBe("There is already a step at TP. Edit that step instead.");
    expect(stepClash(sheet, { ...drop, id: "new" }, null)).toMatch(/already has a Drop step/);
    expect(stepClash(sheet, { ...charge, id: "new" }, null)).toMatch(/already has a Charge step/);
    // Moving a step onto its own temperature, or a drop by FC+ time, is fine.
    expect(stepClash(sheet, bt(150), "b150")).toBeNull();
    expect(stepClash(sheet, { ...bt(160), id: "new" }, null)).toBeNull();
    const window = row("w", { kind: "WINDOW", probe: "BT", low: 168, high: 174, action: "Watch" });
    expect(stepClash([charge, window], { ...bt(170), id: "new" }, null)).toMatch(/Rising BT 170 °C/);
  });

  it("reads the form, including Drop by BT, time or FC+ and offsets after events", () => {
    expect(timeOf(form({ value: "142" }), "BT")).toEqual({ time: { kind: "BT", probe: "BT", c: 142 }, drop: false });
    expect(timeOf(form({ value: "hot" }), "BT")).toEqual({ error: "Enter the bean temperature in °C, for example 142." });
    expect(timeOf(form({ kind: "FC_PLUS", value: "1:04" }), "BT")).toEqual({ time: { kind: "FC", seconds: 64 }, drop: false });
    expect(timeOf(form({ kind: "DROP", dropBy: "BT", value: "205" }), "BT")).toEqual({ time: { kind: "BT", probe: "BT", c: 205 }, drop: true });
    expect(timeOf(form({ kind: "DROP", dropBy: "CLOCK", value: "9:56" }), "BT")).toEqual({ time: { kind: "CLOCK", seconds: 596 }, drop: true });
    expect(timeOf(form({ kind: "TP" }), "BT")).toEqual({ time: { kind: "EVENT", event: "TURN", offset: 0 }, drop: false });
    expect(timeOf(form({ kind: "FC", value: "0:15" }), "BT")).toEqual({ time: { kind: "EVENT", event: "FIRST_CRACK", offset: 15 }, drop: false });
    expect(timeOf(form({ kind: "WINDOW", value: "174", high: "168", text: "Watch" }), "BT")).toHaveProperty("error");
    expect(timeOf(form({ kind: "CUE", text: "  " }), "BT")).toEqual({ error: "Describe the cue." });
    // Editing a saved step starts from its own trigger.
    expect(formOf(drop)).toMatchObject({ kind: "DROP", dropBy: "FC_PLUS", value: "1:30" });
    expect(formOf(row("t", { kind: "EVENT", event: "TURN", offset: 30 }))).toMatchObject({ kind: "TP", value: "0:30" });
  });

  it("edits a saved Drop on any trigger without changing that trigger", () => {
    const drops: RunSheetRow["time"][] = [
      { kind: "CLOCK", seconds: 596 },
      { kind: "WINDOW", probe: "BT", low: 204, high: 207, action: "Drop when the colour is right" },
      { kind: "MANUAL", cue: "Smoke turns blue" },
      { kind: "EVENT", event: "FIRST_CRACK", offset: 75 },
      { kind: "EVENT", event: "DRY_END", offset: 0 },
      { kind: "BT", probe: "BT", c: 205 },
      { kind: "FC", seconds: 80 },
    ];
    for (const time of drops) {
      const saved = row("d", time, { stage: "Drop" });
      const edit = formOf(saved);
      expect(edit.kind).toBe("DROP");
      expect(timeOf(edit, "BT")).toEqual({ time, drop: true });
    }
    expect(formOf(row("d", drops[1]!, { milestone: "DROP" })).dropBy).toBe("WINDOW");
    expect(formOf(row("d", drops[2]!, { milestone: "DROP" })).dropBy).toBe("CUE");
  });

  it("allows several waits after one event, but not two steps at the same moment", () => {
    const tp30 = row("tp30", { kind: "EVENT", event: "TURN", offset: 30 });
    expect(stepClash([charge, tp, bt(150)], tp30, null)).toBeNull();
    expect(ids(placeStep([charge, tp, bt(150)], tp30))).toEqual(["charge", "tp", "tp30", "b150"]);
    expect(ids(placeStep([charge, tp30, bt(150)], tp))).toEqual(["charge", "tp", "tp30", "b150"]);
    // FC+0:30 and first crack with a 0:30 wait are the same moment.
    const fc30 = row("fc30", { kind: "EVENT", event: "FIRST_CRACK", offset: 30 });
    expect(stepClash([charge, fc, plus(30)], fc30, null)).toBe("There is already a step at FC+0:30. Edit that step instead.");
    expect(stepClash([charge, fc30], { ...plus(30), id: "new" }, null)).toMatch(/already a step at FC\+0:30/);
    expect(ids(placeStep([charge, fc, plus(20), plus(60)], fc30))).toEqual(["charge", "fc", "f20", "fc30", "f60"]);
    // Charge and a time of 0:00 are the same moment too.
    expect(stepClash([charge], row("c0", { kind: "CLOCK", seconds: 0 }), null)).not.toBeNull();
    // A Drop can no longer sit on another step's trigger.
    expect(stepClash([charge, bt(205)], row("d", { kind: "BT", probe: "BT", c: 205 }, { milestone: "DROP" }), null)).not.toBeNull();
  });

  it("lets an older sheet with two steps at one moment be edited, as long as the trigger stays", () => {
    const twin = { ...plus(30), id: "twin" };
    const sheet = [charge, plus(30), twin];
    expect(stepClash(sheet, { ...twin, stage: "Development" }, "twin")).toBeNull();
    expect(stepClash(sheet, { ...twin, time: { kind: "FC", seconds: 40 } }, "twin")).toBeNull();
    expect(stepClash([charge, plus(30), plus(40)], { ...plus(40), time: { kind: "FC", seconds: 30 } }, "f40")).not.toBeNull();
  });

  it("keeps steps below the drop limit, and lets Drop sit on it", () => {
    expect(limitIssue({ kind: "BT", probe: "BT", c: 208 }, false, 208)).toBe("Keep this below the 208 °C drop limit.");
    expect(limitIssue({ kind: "BT", probe: "BT", c: 208 }, true, 208)).toBeNull();
    expect(limitIssue({ kind: "BT", probe: "BT", c: 209 }, true, 208)).not.toBeNull();
    expect(limitIssue({ kind: "FC", seconds: 64 }, true, 208)).toBeNull();
    expect(limitIssue({ kind: "BT", probe: "BT", c: 250 }, false, null)).toBeNull();
  });
});

describe("adjusting a range of steps", () => {
  const heat = { id: "heat", name: "Heat", unit: "%", min: 0, max: 100, step: 5 };
  const at = (c: number, h: number | null) => ({ ...bt(c), settings: { heat: h, air: 30 } });
  const sheet = [{ ...charge, settings: { heat: 85, air: 15 } }, at(128, 75), at(170, 60), at(175, null), at(180, 50), at(198, 45)];

  it("changes the control on every step between the two BTs that sets it, and leaves kept values alone", () => {
    const { rows, changed } = adjustRange(sheet, 170, 180, heat, -5);
    expect(changed).toBe(2);
    expect(rows.map((r) => r.settings.heat)).toEqual([85, 75, 55, null, 45, 45]);
    expect(rows.map((r) => r.settings.air)).toEqual([15, 30, 30, 30, 30, 30]);
  });

  it("keeps the result inside the control's limits and its allowed values", () => {
    expect(adjustRange(sheet, 120, 130, heat, 50).rows[1]!.settings.heat).toBe(100);
    expect(adjustRange(sheet, 190, 200, { ...heat, allowed: [0, 40, 60] }, -2).rows[5]!.settings.heat).toBe(40);
  });

  it("keeps the steps after the range on the value they held before", () => {
    const { rows, changed } = adjustRange(sheet, 170, 172, heat, -5);
    expect(changed).toBe(1);
    expect(rows.map((r) => r.settings.heat)).toEqual([85, 75, 55, 60, 50, 45]);
  });

  it("lands on a value the control can be set to", () => {
    expect(adjustRange(sheet, 170, 170, heat, -3).rows[2]!.settings.heat).toBe(55);
    expect(adjustRange(sheet, 170, 170, heat, -2)).toEqual({ rows: sheet, changed: 0 });
  });

  it("changes nothing outside the range or when no step there sets the control", () => {
    expect(adjustRange(sheet, 174, 176, heat, 5)).toEqual({ rows: sheet, changed: 0 });
  });

  it("finds the whole degree halfway between two BTs", () => {
    expect(halfway(135, 150)).toBe(143);
    expect(halfway(160, 170)).toBe(165);
    expect(halfway(170, 171)).toBeNull();
    expect(halfway(null, 150)).toBeNull();
  });

  it("moves a step into BT order when its BT is typed", () => {
    const rows = [charge, tp, bt(135), bt(150), bt(165), fc, drop];
    expect(ids(moveToBt(rows, "b135", 160) as RunSheetRow[])).toEqual(["charge", "tp", "b150", "b135", "b165", "fc", "drop"]);
    expect((moveToBt(rows, "b135", 160) as RunSheetRow[]).find((r) => r.id === "b135")!.time).toEqual({ kind: "BT", probe: "BT", c: 160 });
    // Above every BT step: after the last one, before first crack.
    expect(ids(moveToBt(rows, "b135", 178) as RunSheetRow[])).toEqual(["charge", "tp", "b150", "b165", "b135", "fc", "drop"]);
    // Below every BT step: where the lowest one was.
    expect(ids(moveToBt(rows, "b165", 120) as RunSheetRow[])).toEqual(["charge", "tp", "b165", "b135", "b150", "fc", "drop"]);
    expect(moveToBt(rows, "b135", 150)).toBe("taken");
  });
});
