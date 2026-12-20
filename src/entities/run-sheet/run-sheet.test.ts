import { describe, expect, it } from "vitest";
import {
  fillStagesBefore,
  markStep,
  stageOptions,
  changeCountLine,
  changeLines,
  diffRunSheet,
  formatClock,
  formatSheetTime,
  milestoneOffsetLine,
  dropRow,
  heldSettings,
  insertIndex,
  markMilestone,
  milestoneOf,
  moveRow,
  parseSheetTime,
  typeTime,
  resolveSheetTime,
  whyLine,
  type RunSheetRow,
  type SheetTime,
} from "./run-sheet";

describe("parseSheetTime", () => {
  it("reads clock times as seconds from charge", () => {
    expect(parseSheetTime("0:00")).toEqual({ kind: "CLOCK", seconds: 0 });
    expect(parseSheetTime("8:20")).toEqual({ kind: "CLOCK", seconds: 500 });
    expect(parseSheetTime(" 10:06 ")).toEqual({ kind: "CLOCK", seconds: 606 });
  });

  it("reads FC+ times as seconds after first crack", () => {
    expect(parseSheetTime("FC+0:40")).toEqual({ kind: "FC", seconds: 40 });
    expect(parseSheetTime("fc+1:15")).toEqual({ kind: "FC", seconds: 75 });
  });

  it("refuses anything else", () => {
    for (const bad of ["", "8", "8:6", "8:60", "FC-0:20", "FC+", "abc", "1:2:3"])
      expect(parseSheetTime(bad)).toBeNull();
  });

  it("round-trips through formatSheetTime", () => {
    for (const text of ["0:00", "4:45", "10:06", "FC+0:40", "FC+1:20"])
      expect(formatSheetTime(parseSheetTime(text)!)).toBe(text);
  });
});

describe("resolveSheetTime", () => {
  it("leaves clock times alone", () => {
    expect(resolveSheetTime({ kind: "CLOCK", seconds: 285 }, 514)).toBe(285);
  });

  it("resolves FC+ against the real first crack", () => {
    // Planned FC+1:20; FC came at 8:34, so drop is due at 9:54.
    expect(resolveSheetTime({ kind: "FC", seconds: 80 }, 514)).toBe(594);
  });

  it("cannot resolve FC+ before first crack is known", () => {
    expect(resolveSheetTime({ kind: "FC", seconds: 80 }, null)).toBeNull();
  });
});

describe("formatClock", () => {
  it("writes m:ss", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(82)).toBe("1:22");
    expect(formatClock(606)).toBe("10:06");
  });
});

const CONTROLS = [
  { id: "heater", label: "Heat" },
  { id: "airflow", label: "Air" },
  { id: "drum", label: "Drum" },
];

const t = (text: string): SheetTime => parseSheetTime(text)!;

const row = (
  id: string,
  time: string,
  stage: string,
  settings: Record<string, number | null>,
): RunSheetRow => ({
  id,
  time: t(time),
  stage,
  watchFor: "",
  settings: { ...Object.fromEntries(CONTROLS.map((c) => [c.id, null])), ...settings },
});

const PROFILE: RunSheetRow[] = [
  row("charge", "0:00", "Charge", { heater: 70, airflow: 2, drum: 6 }),
  row("tp", "1:30", "Turning point", { heater: 80 }),
  row("dry", "4:45", "Dry end", { airflow: 3 }),
  row("maillard", "6:30", "Maillard", { heater: 65 }),
  row("fc", "8:36", "First crack", { heater: 50, airflow: 5 }),
  row("dev", "FC+0:40", "Development", { heater: 40 }),
  row("drop", "FC+1:10", "Drop", { airflow: 9 }),
];

describe("diffRunSheet", () => {
  it("finds nothing when the sheet is unchanged", () => {
    const diff = diffRunSheet(PROFILE, PROFILE, CONTROLS);
    expect(diff.changes).toEqual([]);
    expect(diff.rows.every((r) => r.status === "SAME")).toBe(true);
  });

  it("marks the exact cells that changed, with their old values", () => {
    const edited = PROFILE.map((r) =>
      r.id === "maillard"
        ? { ...r, time: t("6:20") }
        : r.id === "dev"
          ? { ...r, settings: { ...r.settings, heater: 45 } }
          : r.id === "drop"
            ? { ...r, time: t("FC+1:20") }
            : r,
    );
    const diff = diffRunSheet(PROFILE, edited, CONTROLS);
    const byId = Object.fromEntries(diff.rows.map((r) => [r.row.id, r]));
    expect(byId.maillard!.timeWas).toEqual(t("6:30"));
    expect(byId.dev!.settingsWas).toEqual({ heater: 40 });
    expect(byId.drop!.timeWas).toEqual(t("FC+1:10"));
    expect(byId.charge!.status).toBe("SAME");
    expect(diff.changes).toHaveLength(3);
  });

  it("does not count writing out the setting a blank already held", () => {
    // The sheet drops heat at the Maillard step, then writes 40 back at first crack where the plan held 40 from above.
    const plan = PROFILE.map((r) => (r.id === "fc" ? { ...r, settings: { ...r.settings, heater: null } } : r.id === "maillard" ? { ...r, settings: { ...r.settings, heater: 40 } } : r));
    const ran = PROFILE.map((r) => (r.id === "maillard" ? { ...r, settings: { ...r.settings, heater: 35 } } : r.id === "fc" ? { ...r, settings: { ...r.settings, heater: 40 } } : r));
    const diff = diffRunSheet(plan, ran, CONTROLS);
    expect(diff.changes).toEqual([{ kind: "SETTING", rowId: "maillard", controlId: "heater", was: 40, now: 35 }]);
    expect(diff.rows.find((r) => r.row.id === "fc")!.status).toBe("SAME");
  });

  it("marks a row that is not in the source as added", () => {
    const edited = [
      ...PROFILE.slice(0, 6),
      row("extra", "FC+1:00", "Development", { airflow: 6 }),
      PROFILE[6]!,
    ];
    const diff = diffRunSheet(PROFILE, edited, CONTROLS);
    const added = diff.rows.find((r) => r.row.id === "extra")!;
    expect(added.status).toBe("ADDED");
    expect(diff.changes).toEqual([{ kind: "ADDED", rowId: "extra", time: t("FC+1:00") }]);
  });

  it("reports a planned setting left blank as skipped", () => {
    const edited = PROFILE.map((r) =>
      r.id === "dev" ? { ...r, settings: { ...r.settings, heater: null } } : r,
    );
    expect(diffRunSheet(PROFILE, edited, CONTROLS).changes).toEqual([
      { kind: "SKIPPED", rowId: "dev", controlId: "heater", value: 40, time: t("FC+0:40") },
    ]);
  });

  it("reports every setting of a removed row as skipped", () => {
    const edited = PROFILE.filter((r) => r.id !== "fc");
    expect(diffRunSheet(PROFILE, edited, CONTROLS).changes).toEqual([
      { kind: "SKIPPED", rowId: "fc", controlId: "heater", value: 50, time: t("8:36") },
      { kind: "SKIPPED", rowId: "fc", controlId: "airflow", value: 5, time: t("8:36") },
    ]);
  });

  it("measures a move across clock and FC+ times when first crack is known", () => {
    const edited = PROFILE.map((r) => (r.id === "drop" ? { ...r, time: t("9:56") } : r));
    // FC at 8:34: FC+1:10 is 9:44, so 9:56 is 12 s later.
    const [change] = diffRunSheet(PROFILE, edited, CONTROLS, { firstCrackSeconds: 514 }).changes;
    expect(change).toEqual({ kind: "MOVED", rowId: "drop", seconds: 12, was: t("FC+1:10"), now: t("9:56") });
  });

  it("still reports a move it cannot measure", () => {
    const edited = PROFILE.map((r) => (r.id === "drop" ? { ...r, time: t("9:56") } : r));
    const [change] = diffRunSheet(PROFILE, edited, CONTROLS).changes;
    expect(change).toEqual({ kind: "MOVED", rowId: "drop", seconds: null, was: t("FC+1:10"), now: t("9:56") });
  });
});

describe("change lines", () => {
  const lines = (edited: RunSheetRow[], fc?: number) =>
    changeLines(
      diffRunSheet(PROFILE, edited, CONTROLS, { firstCrackSeconds: fc ?? null }).changes,
      CONTROLS,
      "profile",
    );

  it("words a move from the template", () => {
    const edited = PROFILE.map((r) => (r.id === "maillard" ? { ...r, time: t("6:20") } : r));
    expect(lines(edited)).toEqual(["Moved 10 s earlier (was 6:30 in profile)"]);
  });

  it("words a later move from the template", () => {
    const edited = PROFILE.map((r) => (r.id === "drop" ? { ...r, time: t("FC+1:20") } : r));
    expect(lines(edited)).toEqual(["Moved 10 s later (was FC+1:10 in profile)"]);
  });

  it("words a setting change from the template", () => {
    const edited = PROFILE.map((r) =>
      r.id === "dev" ? { ...r, settings: { ...r.settings, heater: 45 } } : r,
    );
    expect(lines(edited)).toEqual(["Heat: 40 → 45"]);
  });

  it("compares a setting typed into a blank cell with the setting it replaced", () => {
    // Air was blank at Development, so it held 5 from first crack.
    const edited = PROFILE.map((r) =>
      r.id === "dev" ? { ...r, settings: { ...r.settings, airflow: 7 } } : r,
    );
    expect(lines(edited)).toEqual(["Air: 5 → 7"]);
  });

  it("words added and skipped rows from the templates", () => {
    const edited = [
      ...PROFILE.slice(0, 5),
      row("extra", "FC+1:00", "Development", { airflow: 6 }),
      PROFILE[6]!,
    ];
    expect(lines(edited)).toEqual([
      "Skipped (was Heat 40 at FC+0:40)",
      "Added (not in profile)",
    ]);
  });

  it("falls back to the setting template for a move it cannot measure", () => {
    const edited = PROFILE.map((r) => (r.id === "drop" ? { ...r, time: t("9:56") } : r));
    expect(lines(edited)).toEqual(["Time: FC+1:10 → 9:56"]);
  });

  it("counts changes from the template", () => {
    expect(changeCountLine(3, "profile")).toBe("3 changes vs. profile");
  });

  it("words milestone offsets and reasons from the templates", () => {
    expect(milestoneOffsetLine(292, 285)).toBe("7 s later than planned");
    expect(milestoneOffsetLine(514, 516)).toBe("2 s earlier than planned");
    expect(milestoneOffsetLine(500, 500)).toBeNull();
    expect(whyLine("smoke came early at first crack.")).toBe(
      "Why: smoke came early at first crack.",
    );
  });
});

describe("moveRow", () => {
  const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id);
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("swaps a step with the one above or below", () => {
    expect(ids(moveRow(rows, 1, -1))).toEqual(["b", "a", "c"]);
    expect(ids(moveRow(rows, 1, 1))).toEqual(["a", "c", "b"]);
  });

  it("leaves the sheet alone at either end", () => {
    expect(moveRow(rows, 0, -1)).toBe(rows);
    expect(moveRow(rows, 2, 1)).toBe(rows);
  });
});

describe("dropRow", () => {
  const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id);
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

  it("puts a dragged step above or below the step it was dropped on", () => {
    expect(ids(dropRow(rows, 0, 2, "bottom"))).toEqual(["b", "c", "a", "d"]);
    expect(ids(dropRow(rows, 0, 2, "top"))).toEqual(["b", "a", "c", "d"]);
    expect(ids(dropRow(rows, 3, 0, "top"))).toEqual(["d", "a", "b", "c"]);
    expect(ids(dropRow(rows, 3, 1, "bottom"))).toEqual(["a", "b", "d", "c"]);
  });

  it("leaves the sheet alone when the step lands where it was", () => {
    expect(dropRow(rows, 1, 1, "top")).toBe(rows);
    expect(dropRow(rows, 1, 0, "bottom")).toBe(rows);
    expect(dropRow(rows, 1, 2, "top")).toBe(rows);
  });
});

describe("milestones", () => {
  const row = (id: string, stage: string, milestone?: "DRY_END" | "FIRST_CRACK" | "DROP" | null): RunSheetRow =>
    ({ id, time: { kind: "CLOCK", seconds: 0 }, stage, watchFor: "", settings: {}, ...(milestone === undefined ? {} : { milestone }) });

  it("goes by the stage name on a sheet nobody has marked", () => {
    expect([row("a", "Dry end"), row("b", " first crack "), row("c", "Drop"), row("d", "FC")].map(milestoneOf))
      .toEqual(["DRY_END", "FIRST_CRACK", "DROP", null]);
  });

  it("goes by the mark once a step has one, even against its name", () => {
    expect(milestoneOf(row("a", "FC", "FIRST_CRACK"))).toBe("FIRST_CRACK");
    expect(milestoneOf(row("b", "First crack", null))).toBeNull();
  });

  it("moves a mark to the step picked, and takes it off every other step", () => {
    const rows = [row("a", "Dry end"), row("b", "First crack"), row("c", "FC")];
    const marked = markMilestone(rows, "FIRST_CRACK", "c");
    expect(marked.map(milestoneOf)).toEqual(["DRY_END", null, "FIRST_CRACK"]);
    expect(markMilestone(marked, "FIRST_CRACK", null).map(milestoneOf)).toEqual(["DRY_END", null, null]);
  });
});

describe("insertIndex", () => {
  const at = (id: string, time: SheetTime, stage = "", milestone?: "FIRST_CRACK" | null): RunSheetRow =>
    ({ id, time, stage, watchFor: "", settings: {}, ...(milestone === undefined ? {} : { milestone }) });
  const sheet = [
    at("charge", { kind: "CLOCK", seconds: 0 }),
    at("dry", { kind: "CLOCK", seconds: 280 }),
    at("fc", { kind: "CLOCK", seconds: 500 }, "First crack"),
    at("drop", { kind: "FC", seconds: 90 }),
  ];

  it("puts a step after every step at or before its time", () => {
    expect(insertIndex(sheet, { kind: "CLOCK", seconds: 390 })).toBe(2);
    expect(insertIndex(sheet, { kind: "CLOCK", seconds: 280 })).toBe(2);
    expect(insertIndex(sheet, { kind: "CLOCK", seconds: 0 })).toBe(1);
  });

  it("places FC+ times from the first crack step, and after every clock time when there is none", () => {
    expect(insertIndex(sheet, { kind: "FC", seconds: 30 })).toBe(3);
    expect(insertIndex(sheet, { kind: "CLOCK", seconds: 560 })).toBe(3);
    expect(insertIndex(sheet, { kind: "CLOCK", seconds: 600 })).toBe(4);
    const unmarked = sheet.map((row) => ({ ...row, milestone: null }));
    expect(insertIndex(unmarked, { kind: "FC", seconds: 30 })).toBe(3);
    expect(insertIndex(unmarked, { kind: "CLOCK", seconds: 9999 })).toBe(3);
  });
});

describe("heldSettings", () => {
  const at = (id: string, settings: Record<string, number | null>): RunSheetRow =>
    ({ id, time: { kind: "CLOCK", seconds: 0 }, stage: id, watchFor: "", settings });
  const sheet = [at("a", { c1: 80, c2: 30 }), at("b", { c1: 70, c2: null }), at("c", { c1: null, c2: null, c3: 65 })];

  it("carries each control's last value down the sheet", () => {
    expect(heldSettings(sheet, 0)).toEqual({});
    expect(heldSettings(sheet, 2)).toEqual({ c1: 70, c2: 30 });
    expect(heldSettings(sheet, 3)).toEqual({ c1: 70, c2: 30, c3: 65 });
  });
});

describe("typeTime", () => {
  const typed = (text: string) => typeTime(text, text.length).text;

  it("keeps digits only and puts the colon in before the last two", () => {
    expect(["5", "52", "520", "1230", "12305"].map(typed)).toEqual(["5", "52", "5:20", "12:30", "12:30"]);
    expect(typed("5:2")).toBe("52");
    expect(typed("5:200")).toBe("52:00");
    expect(typed("8.20")).toBe("8:20");
    expect(typed("fc+040")).toBe("0:40");
  });

  it("keeps the cursor after the same digits", () => {
    expect(typeTime("21:45", 2)).toEqual({ text: "21:45", caret: 2 });
    expect(typeTime("520", 1)).toEqual({ text: "5:20", caret: 1 });
    expect(typeTime("1:30", 0)).toEqual({ text: "1:30", caret: 0 });
  });

  it("only ever produces text the time parser reads, once it is a whole time", () => {
    for (const text of ["520", "1230", "040", "0000"]) expect(parseSheetTime(typed(text))).not.toBeNull();
  });
});

describe("stages", () => {
  const step = (id: string, stage: string): RunSheetRow => ({ id, time: { kind: "CLOCK", seconds: 0 }, stage, watchFor: "", settings: {} });

  it("fills the blank steps before a new stage with the stage above them", () => {
    const rows = [step("a", "Drying"), step("b", ""), step("c", " "), step("d", "Maillard"), step("e", "")];
    expect(fillStagesBefore(rows, 3).map((r) => r.stage)).toEqual(["Drying", "Drying", "Drying", "Maillard", ""]);
  });

  it("leaves the sheet alone when nothing above has a stage, or the step has none", () => {
    expect(fillStagesBefore([step("a", ""), step("b", "Maillard")], 1).map((r) => r.stage)).toEqual(["", "Maillard"]);
    expect(fillStagesBefore([step("a", "Drying"), step("b", ""), step("c", "")], 2).map((r) => r.stage)).toEqual(["Drying", "", ""]);
  });

  it("offers the sheet's stages first, then the common ones, each once", () => {
    const options = stageOptions([step("a", "Preheat"), step("b", "drying"), step("c", "")]);
    expect(options.slice(0, 3)).toEqual(["Preheat", "drying", "Charge"]);
    expect(options.filter((o) => o.toLowerCase() === "drying")).toEqual(["drying"]);
  });

  it("marks or clears one step's milestone", () => {
    const rows = [step("a", "Dry end"), step("b", "Maillard")];
    expect(markStep(rows, "b", "DRY_END").map((r) => r.milestone)).toEqual([null, "DRY_END"]);
    expect(markStep(rows, "a", null).map((r) => r.milestone)).toEqual([null, null]);
  });
});
