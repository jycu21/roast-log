import { describe, expect, it } from "vitest";
import type { AsRoastedRow, RunSheetRow } from "../../../shared/api/contracts";
import { chartEnd, cuppedLine, lastStepSeconds, unplacedSteps, deviations, phaseLabel, phases, settingAt, settingSteps, tastingChips } from "./roast";

const row = (id: string, time: RunSheetRow["time"], stage: string, heat: number | null, air: number | null): RunSheetRow =>
  ({ id, time, stage, watchFor: "", settings: { heat, air } });
const controls = [{ id: "heat", label: "Heat" }, { id: "air", label: "Air" }];
const plan = [
  row("c", { kind: "CLOCK", seconds: 0 }, "Charge", 70, 2),
  row("f", { kind: "CLOCK", seconds: 520 }, "First crack", 50, 5),
  row("v", { kind: "FC", seconds: 40 }, "Development", 40, null),
];
const why = (r: RunSheetRow, text = ""): AsRoastedRow => ({ ...r, why: text });

describe("roast page", () => {
  it("splits the roast into phases", () => {
    const [drying, maillard, dev] = phases(290, 520, 590);
    expect([drying, maillard, dev].map((p) => phaseLabel(p!))).toEqual(["Drying 4:50", "Maillard 3:50", "Dev 1:10"]);
    expect(dev!.share).toBeCloseTo(70 / 590);
    expect(phases(null, 520, 590)).toEqual([]);
  });

  it("follows one control through the sheet, holding blanks", () => {
    const steps = settingSteps(plan, "heat", 520);
    expect(steps).toEqual([{ from: 0, value: 70 }, { from: 520, value: 50 }, { from: 560, value: 40 }]);
    expect(settingAt(steps, 530)).toBe(50);
    expect(settingSteps(plan, "air", 520)).toEqual([{ from: 0, value: 2 }, { from: 520, value: 5 }]);
  });

  it("lists deviations from the plan with their reasons", () => {
    const roast = {
      sourceKind: "PLAN" as const, sourceRows: plan, firstCrackSeconds: 520,
      rows: [why(plan[0]!), why({ ...plan[1]!, settings: { heat: 50, air: 7 } }, "Smoke came early."), why({ ...plan[2]!, settings: { heat: null, air: null } }, "Held heat.")],
    };
    expect(deviations(roast, controls)).toEqual([
      { time: "8:40", seconds: 520, controlId: "air", line: "Air: 5 → 7", why: "Smoke came early." },
      { time: "9:20", seconds: 560, controlId: "heat", line: "Skipped (was Heat 40 at FC+0:40)", why: "Held heat." },
    ]);
    expect(deviations({ ...roast, sourceKind: "BLANK" }, controls)).toEqual([]);
  });

  it("turns cupping picks into chips", () => {
    expect(tastingChips({
      mainTastes: ["SWEET"], verdict: "SLIGHTLY_LIGHT",
      aroma: [{ word: "jasmine", family: "Floral", group: "Floral" }],
      flavour: [{ word: "red apple", family: "Fruity", group: "Other fruit" }, { word: "rose", family: "Floral", group: "Floral" }, { word: "mine", family: null, group: null }, { word: "honey", family: "Sweet", group: "Sweet" }],
    })).toEqual(["Sweet", "Floral", "Fruity", "Roast: slightly light"]);
  });

  it("writes the fixed lines", () => {
    expect(cuppedLine("2026-12-10", 5)).toBe("Cupped 10 Dec · 5 days rest");
    expect(chartEnd([590, null])).toBe(600);
  });
});

describe("a roast saved without its milestones", () => {
  it("runs the chart past the last step it can place, so later steps are not cut off", () => {
    expect(lastStepSeconds(plan, null)).toBe(520);
    expect(lastStepSeconds(plan, 520)).toBe(560);
    expect(chartEnd([null, lastStepSeconds(plan, null)! + 30])).toBe(600);
  });

  it("counts the FC+ steps that need a first crack time to be placed", () => {
    expect(unplacedSteps(plan, null)).toBe(1);
    expect(unplacedSteps(plan, 520)).toBe(0);
  });
});
