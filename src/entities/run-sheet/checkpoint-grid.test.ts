import { describe, expect, it } from "vitest";
import { CheckpointGridSchema, type CheckpointGrid, type RunSheetRow } from "../../shared/api/contracts";
import { authoredSteps, checkpointTemperatures, projectCheckpoints } from "./checkpoint-grid";
import { heldSetting, resolveSheetTime } from "./run-sheet";

const grid: CheckpointGrid = { pattern: "0358", startC: 165, endC: 180 };
const row = (id: string, time: RunSheetRow["time"], heat: number | null = null): RunSheetRow =>
  ({ id, time, settings: { heat }, watchFor: "", stage: "" });
const bt = (c: number, heat: number | null = null) => row("b" + c, { kind: "BT", c, probe: "BT" }, heat);
const charge = row("charge", { kind: "CHARGE" }, 80);
const drop = { ...row("drop", { kind: "FC", seconds: 64 }), milestone: "DROP" as const };
const project = (rows: RunSheetRow[], max: number | null = null) => projectCheckpoints(rows, grid, "BT", max);
const cues = (rows: RunSheetRow[]) => rows.map(r => r.time.kind === "BT" ? r.time.c : r.time.kind);

describe("planning checkpoints", () => {
  it("uses temperature digits, even for a partial decade", () => {
    expect(checkpointTemperatures({ ...grid, startC: 166 })).toEqual([168, 170, 173, 175, 178, 180]);
    expect(checkpointTemperatures({ ...grid, pattern: "05" })).toEqual([165, 170, 175, 180]);
    for (const patch of [{ startC: 0 }, { endC: 9999 }, { endC: 164 }, { startC: 165.5 }, { pattern: "random" }])
      expect(CheckpointGridSchema.safeParse({ ...grid, ...patch }).success).toBe(false);
  });

  it("supports the optional 5 °C then 0/5/8 pattern without inferring dry end or first crack", () => {
    const preset = { pattern: "5-058" as const, startC: 130, endC: 198 };
    const result = projectCheckpoints([charge, drop], preset, "BT", 208);
    expect(cues(result.rows)).toEqual(["CHARGE", 130, 135, 140, 145, 150, 155, 160, 165,
      168, 170, 175, 178, 180, 185, 188, 190, 195, 198, "FC"]);
    expect(result.rows.slice(1, -1).every(r => !r.milestone && !Object.keys(r.settings).length)).toBe(true);
  });

  it("keeps authored order and custom temperatures, storing only the one edited hold", () => {
    const original = [charge, bt(168, 70), bt(174, 65), bt(175), drop];
    const copy = structuredClone(original);
    const view = project(original);
    expect(cues(view.rows)).toEqual(["CHARGE", 165, 168, 170, 173, 174, 175, 178, 180, "FC"]);
    expect(authoredSteps(view, view.rows)).toEqual(original);
    const index = cues(view.rows).indexOf(178);
    expect(heldSetting(view.rows, index, "heat")).toBe(65);
    expect(resolveSheetTime(view.rows[index]!.time, 500)).toBeNull();
    const edited = authoredSteps(view, view.rows.map((r, i) => i === index ? { ...r, settings: { heat: 60 } } : r));
    expect(cues(edited)).toEqual(["CHARGE", 168, 174, 175, 178, "FC"]);
    expect(cues(project(edited).rows)).toEqual(cues(view.rows));
    expect(original).toEqual(copy);
    expect(projectCheckpoints(edited, undefined, "BT", null).rows).toEqual(edited);
  });

  it("keeps explicit repeats, milestones, targets, notes, custom cues and drop in Changes only", () => {
    const view = project([charge, bt(165, 80), { ...bt(168), watchFor: "check" }, bt(169),
      { ...bt(170), targetSeconds: 320 }, { ...bt(173), milestone: "DRY_END" }, bt(175, 75), bt(178), drop]);
    expect(cues(view.rows.filter(r => !view.passiveIds.has(r.id)))).toEqual(["CHARGE", 165, 168, 169, 170, 173, 175, "FC"]);
  });

  it("never crosses a window, hard limit, drop or a mixed cue with unknown order", () => {
    const window = row("window", { kind: "WINDOW", probe: "BT", low: 168, high: 174, action: "Observe" });
    expect(cues(project([charge, window, drop], 178).rows)).toEqual(["CHARGE", 165, "WINDOW", 175, "FC"]);
    expect(cues(project([charge, { ...bt(173), milestone: "DROP" }]).rows)).toEqual(["CHARGE", 165, 168, 170, 173]);
    const mixed = [charge, bt(168), row("clock", { kind: "CLOCK", seconds: 290 }), bt(175), drop];
    expect(cues(project(mixed).rows)).toEqual(["CHARGE", 165, 168, "CLOCK", 175, 178, 180, "FC"]);
    expect(project(mixed).notices.join()).toContain("no clear position");
    expect(project([charge, bt(175), bt(165)]).virtualIds.size).toBe(0);
    expect(projectCheckpoints([charge, bt(175)], grid, "other", null).virtualIds.size).toBe(0);
    expect(cues(project([bt(173, 55), drop]).rows)).toEqual([173, 175, 178, 180, "FC"]);
  });
});
