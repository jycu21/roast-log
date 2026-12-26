import { describe, expect, it } from "vitest";
import type { AsRoastedRow, RunSheetRow } from "../../../shared/api/contracts";
import { btSchedule, chartEnd, cuppedLine, lastStepSeconds, unplacedSteps, deviations, mainTasteLabels, phaseLabel, phases, settingAt, settingSteps, tastingChips, tastingNoteChips, tastingNoteGroups } from "./roast";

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

  it("turns cupping picks into chips with SCA wheel colours separate from the roast verdict", () => {
    const picks = {
      mainTastes: ["SWEET" as const], verdict: "LIGHT" as const,
      aroma: [{ word: "jasmine", family: "Floral", group: "Floral" }],
      flavour: [{ word: "red apple", family: "Fruity", group: "Other fruit" }, { word: "rose", family: "Floral", group: "Floral" }, { word: "mine", family: null, group: null }, { word: "honey", family: "Sweet", group: "Sweet" }],
    };
    expect(tastingChips(picks)).toEqual(["Sweet", "Floral", "Fruity", "Roast: light"]);
    expect(tastingNoteChips(picks)).toEqual([
      { label: "Sweet", color: "#F16521" },
      { label: "Floral", color: "#EC008B" },
      { label: "Fruity", color: "#ED1C24" },
    ]);
    expect(tastingNoteChips({ mainTastes: ["SOUR"], aroma: [], flavour: [{ word: "clove", family: "Spices", group: "Brown spice" }] })).toEqual([
      { label: "Sour", color: null },
      { label: "Spices", color: "#B81141" },
    ]);
    expect(tastingNoteGroups({
      aroma: [{ word: "cherry", family: "Fruity", group: "Other fruit" }],
      flavour: [{ word: "dark chocolate", family: "Nutty/Cocoa", group: "Cocoa" }, { word: "oolong", family: null, group: null }],
    })).toEqual([
      { label: "Fragrance & aroma", notes: [{ word: "cherry", color: "#E61457" }] },
      { label: "Flavor & aftertaste", notes: [{ word: "dark chocolate", color: "#4A271E" }, { word: "oolong", color: "#5E5C55" }] },
    ]);
    expect(mainTasteLabels({ mainTastes: ["SWEET", "SOUR"] })).toEqual(["Sweet", "Sour"]);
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

describe("settings by BT", () => {
  const bt = (c: number): RunSheetRow["time"] => ({ kind: "BT", probe: "BT", c });
  const sheet = [
    row("c", { kind: "CHARGE" }, "Charge", 85, 15),
    row("a", bt(128), "Drying", 75, 25),
    row("b", bt(135), "Drying", null, 30),
    row("d", bt(198), "Maillard", null, 80),
  ];

  it("lays out a charge-then-BT sheet along rising BT, holding blanks", () => {
    expect(btSchedule(sheet, ["heat", "air"])).toEqual([
      { c: null, settings: { heat: 85, air: 15 } },
      { c: 128, settings: { heat: 75, air: 25 } },
      { c: 135, settings: { heat: 75, air: 30 } },
      { c: 198, settings: { heat: 75, air: 80 } },
    ]);
  });

  it("takes a charge written as 0:00", () => {
    expect(btSchedule([row("c", { kind: "CLOCK", seconds: 0 }, "Charge", 85, 15), ...sheet.slice(1)], ["heat"])?.[0])
      .toEqual({ c: null, settings: { heat: 85 } });
  });

  it("gives no schedule when a step can't sit on the BT line", () => {
    expect(btSchedule([...sheet, row("f", { kind: "FC", seconds: 20 }, "Development", 40, null)], ["heat"])).toBeNull();
    expect(btSchedule([sheet[0]!, row("x", bt(150), "Drying", 70, 30), row("y", bt(140), "Drying", 65, 30)], ["heat"])).toBeNull();
    expect(btSchedule([sheet[0]!], ["heat"])).toBeNull();
    expect(btSchedule(sheet.slice(1), ["heat"])).toBeNull();
  });
});
