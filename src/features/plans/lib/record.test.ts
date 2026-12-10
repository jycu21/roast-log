import { describe, expect, it } from "vitest";
import type { RunSheetRow } from "../../../shared/api/contracts";
import { clockInput, dropLine, milestoneOf, nextRoastNumber, parseClock, plannedMilestones, withMilestones } from "./record";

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

  it("numbers the next roast after the highest", () => {
    expect(nextRoastNumber([{ number: "R-047" }, { number: "R-003" }])).toBe("R-048");
    expect(nextRoastNumber([])).toBe("R-001");
  });
});
