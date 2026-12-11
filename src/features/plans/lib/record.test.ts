import { describe, expect, it } from "vitest";
import type { RunSheetRow } from "../../../shared/api/contracts";
import { clockInput, dropLine, milestoneOf, parseClock, plannedMilestones, withMilestones } from "./record";

const row = (stage: string, time: RunSheetRow["time"]): RunSheetRow => ({ id: stage, time, stage, watchFor: "", settings: {} });
const plan = [
  row("Charge", { kind: "CLOCK", seconds: 0 }),
  row("Dry end", { kind: "CLOCK", seconds: 285 }),
  row("First crack", { kind: "CLOCK", seconds: 516 }),
  row("Drop", { kind: "FC", seconds: 80 }),
];

describe("record", () => {
  it("finds milestone rows by stage", () => {
    expect(plan.map(milestoneOf)).toEqual([null, "dryEndSeconds", "firstCrackSeconds", "dropSeconds"]);
  });

  it("works out planned times, counting FC+ from the real first crack", () => {
    expect(plannedMilestones(plan, 514)).toEqual({ dryEndSeconds: 285, firstCrackSeconds: 516, dropSeconds: 594 });
    expect(plannedMilestones(plan, null).dropSeconds).toBeNull();
  });

  it("moves milestone rows to when the milestone came, keeping FC+ rows as FC+", () => {
    const moved = withMilestones(plan, { dryEndSeconds: 292, firstCrackSeconds: 514, dropSeconds: 596 });
    expect(moved.map((r) => r.time)).toEqual([
      { kind: "CLOCK", seconds: 0 }, { kind: "CLOCK", seconds: 292 }, { kind: "CLOCK", seconds: 514 }, { kind: "FC", seconds: 82 },
    ]);
    expect(withMilestones(plan, { dryEndSeconds: null, firstCrackSeconds: null, dropSeconds: null })).toEqual(plan);
  });

  it("describes the drop from first crack and the plan", () => {
    expect(dropLine(596, 514, 594)).toBe("FC+1:22 · 2 s later than planned");
    expect(dropLine(596, 514, 596)).toBe("FC+1:22");
    expect(dropLine(596, null, null)).toBeNull();
  });

  it("reads clock times", () => {
    expect(parseClock("8:34")).toBe(514);
    expect(parseClock("")).toBeNull();
    expect(parseClock("FC+0:20")).toBeUndefined();
    expect(clockInput(514)).toBe("8:34");
  });
});

describe("milestones marked by hand", () => {
  it("expects each milestone at the step marked for it, whatever the step is called", () => {
    const marked: RunSheetRow[] = [
      { ...row("Charge", { kind: "CLOCK", seconds: 0 }), milestone: null },
      { ...row("Yellow", { kind: "CLOCK", seconds: 280 }), milestone: "DRY_END" },
      { ...row("First crack", { kind: "CLOCK", seconds: 500 }), milestone: null },
      { ...row("FC", { kind: "CLOCK", seconds: 510 }), milestone: "FIRST_CRACK" },
      { ...row("Out", { kind: "FC", seconds: 75 }), milestone: "DROP" },
    ];
    expect(plannedMilestones(marked, 510)).toEqual({ dryEndSeconds: 280, firstCrackSeconds: 510, dropSeconds: 585 });
    expect(withMilestones(marked, { dryEndSeconds: 290, firstCrackSeconds: 520, dropSeconds: 600 }).map((r) => r.time)).toEqual([
      { kind: "CLOCK", seconds: 0 }, { kind: "CLOCK", seconds: 290 }, { kind: "CLOCK", seconds: 500 },
      { kind: "CLOCK", seconds: 520 }, { kind: "FC", seconds: 80 },
    ]);
  });
});
