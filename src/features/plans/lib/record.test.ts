import { describe, expect, it } from "vitest";
import type { RoastSummary, RunSheetRow } from "../../../shared/api/contracts";
import { clockInput, dropLine, milestoneOf, parseClock, plannedMilestones, sessionForDraft, withMilestones } from "./record";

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

describe("session suggestions", () => {
  const current = { id: "3", number: "R-003", roastDate: "2026-12-12", roastedAt: "2026-12-12T11:00:00Z",
    draft: true, roasterId: "M10" } as RoastSummary;
  const previous = { ...current, id: "2", number: "R-002", roastedAt: "2026-12-12T10:00:00Z" };

  it("starts blank on a new day and uses draft order when the last batch has no session", () => {
    const yesterday = { ...previous, roastDate: "2026-12-11", roastedAt: "2026-12-11T10:00:00Z" };
    expect(sessionForDraft(current, [current, yesterday])).toBeUndefined();
    expect(sessionForDraft(current, [current, previous, yesterday])).toEqual({ position: 2, previous: "R-002" });
    const first = { ...previous, id: "1", number: "R-001" };
    expect(sessionForDraft(current, [previous, first])).toEqual({ position: 3, previous: "R-002" });
  });

  it("leaves finished roasts and saved or cleared sessions alone", () => {
    expect(sessionForDraft({ ...current, draft: false }, [previous])).toBeUndefined();
    for (const session of [null, {}, { id: "Other" }]) {
      const saved = { ...current, evidence: { session } } as RoastSummary;
      expect(sessionForDraft(saved, [previous])).toBe(session);
    }
  });
});
