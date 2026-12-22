import { describe, expect, it } from "vitest";
import type { RunSheetRow } from "../../../shared/api/contracts";
import { dividers, expectedIssue, milestonesOf, phaseAt, phaseOfStage, withPhaseStages } from "./milestones";
import { placeStep } from "./steps";

const row = (id: string, time: RunSheetRow["time"], extra: Partial<RunSheetRow> = {}): RunSheetRow =>
  ({ id, time, stage: "", watchFor: "", settings: {}, ...extra });
const charge = row("charge", { kind: "CHARGE" }, { stage: "Charge" });
const tp = row("tp", { kind: "EVENT", event: "TURN", offset: 0 });
const bt = (c: number, stage = "") => row(`b${c}`, { kind: "BT", probe: "BT", c }, { stage });
const fcPlus = (s: number) => row(`f${s}`, { kind: "FC", seconds: s });
const drop = row("drop", { kind: "FC", seconds: 80 }, { milestone: "DROP" });
const ids = (rows: RunSheetRow[]) => rows.map((r) => r.id);

describe("dry end and first crack on the plan", () => {
  const sheet = [charge, tp, bt(150, "Drying"), bt(160), bt(165), bt(180, "Maillard"), bt(198), bt(203), fcPlus(30), drop];

  it("puts each divider before the first step at or past its BT", () => {
    expect(dividers(sheet, { dryEnd: 165, firstCrack: 201 })).toEqual({ dryEnd: 4, firstCrack: 7 });
    // Lowered, dry end takes the 160 step into Maillard.
    expect(dividers(sheet, { dryEnd: 158, firstCrack: 201 }).dryEnd).toBe(3);
    // Past every BT step, first crack sits before the FC+ steps.
    expect(dividers(sheet, { dryEnd: 165, firstCrack: 210 }).firstCrack).toBe(8);
    expect(phaseAt(3, { dryEnd: 4, firstCrack: 7 })).toBe("Drying");
    expect(phaseAt(7, { dryEnd: 4, firstCrack: 7 })).toBe("Development");
  });

  it("places a divider that is not set by the stages typed, else before first crack and drop", () => {
    expect(dividers(sheet, { dryEnd: null, firstCrack: null })).toEqual({ dryEnd: 5, firstCrack: 8 });
    expect(dividers([charge, bt(150), drop], { dryEnd: null, firstCrack: null })).toEqual({ dryEnd: 2, firstCrack: 2 });
  });

  it("gives a step the phase it now sits in when its stage names another, and keeps other stages", () => {
    const staged = withPhaseStages([charge, bt(150, "Drying"), bt(166, "Drying"), bt(203, "Maillard"), bt(205, "Soak"), drop],
      { dryEnd: 165, firstCrack: 201 });
    expect(staged.map((r) => r.stage)).toEqual(["Charge", "Drying", "Maillard", "Development", "Soak", ""]);
    expect(phaseOfStage("Dev")).toBe("Development");
    expect(phaseOfStage("First crack")).toBeNull();
    expect(phaseOfStage("Dry end")).toBeNull();
    expect(phaseOfStage("Charge")).toBeNull();
  });

  it("saves only what is set, and keeps dry end before first crack", () => {
    expect(milestonesOf({ dryEnd: 165, firstCrack: null })).toEqual({ dryEndC: 165 });
    expect(expectedIssue("dryEnd", 205, { dryEnd: 165, firstCrack: 201 })).toMatch(/before first crack, at 201/);
    expect(expectedIssue("firstCrack", 160, { dryEnd: 165, firstCrack: 201 })).toMatch(/after dry end, at 165/);
    expect(expectedIssue("dryEnd", 158.5, { dryEnd: 165, firstCrack: 201 })).toMatch(/whole number/);
    expect(expectedIssue("dryEnd", 158, { dryEnd: 165, firstCrack: 201 })).toBeNull();
  });

  it("puts a dry end step where dry end is expected, not at the bottom", () => {
    const dry = row("dry", { kind: "EVENT", event: "DRY_END", offset: 0 });
    const plain = [charge, tp, bt(150), bt(165), bt(180), fcPlus(30), drop];
    expect(ids(placeStep(plain, dry, 165))).toEqual(["charge", "tp", "b150", "dry", "b165", "b180", "f30", "drop"]);
    expect(ids(placeStep(plain, dry))).toEqual(["charge", "tp", "b150", "b165", "b180", "f30", "dry", "drop"]);
  });
});
