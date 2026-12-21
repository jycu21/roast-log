import { describe, expect, it } from "vitest";
import type { RunSheetRow } from "../../shared/api/contracts";
import { plotSteps } from "./bt-plot";

const row = (id: string, time: RunSheetRow["time"], settings: RunSheetRow["settings"] = {}, extra: Partial<RunSheetRow> = {}): RunSheetRow =>
  ({ id, time, stage: "", watchFor: "", settings, ...extra });
const places = { turn: 92, dryEnd: 150, firstCrack: 192, drop: 205 };

describe("plotSteps", () => {
  it("puts each step at its BT and TP, first crack and a timed drop where the roast reached them", () => {
    const rows = [
      row("ch", { kind: "CHARGE" }, { heat: 70 }),
      row("tp", { kind: "EVENT", event: "TURN", offset: 0 }, { heat: 60 }),
      row("b1", { kind: "BT", probe: "BT", c: 135 }, { air: 40 }),
      row("fc", { kind: "EVENT", event: "FIRST_CRACK", offset: 0 }, { heat: 45 }),
      row("dr", { kind: "FC", seconds: 90 }, {}, { milestone: "DROP" }),
    ];
    const plot = plotSteps(rows, ["heat", "air"], places)!;
    expect(plot.skipped).toBe(0);
    expect(plot.steps.map((s) => [s.id, s.c])).toEqual([["ch", null], ["tp", 92], ["b1", 135], ["fc", 192], ["dr", 205]]);
    // Blank settings hold the one above.
    expect(plot.steps[2]!.settings).toEqual({ heat: 60, air: 40 });
  });

  it("leaves off a step with no BT to sit at, carrying its settings on", () => {
    const rows = [
      row("ch", { kind: "CHARGE" }, { heat: 70 }),
      row("t", { kind: "CLOCK", seconds: 240 }, { heat: 55 }),
      row("b", { kind: "BT", probe: "BT", c: 170 }),
      row("back", { kind: "BT", probe: "BT", c: 160 }),
    ];
    const plot = plotSteps(rows, ["heat"], { turn: null, dryEnd: null, firstCrack: null, drop: null })!;
    expect(plot.steps.map((s) => s.id)).toEqual(["ch", "b"]);
    expect(plot.steps[1]!.settings.heat).toBe(55);
    expect(plot.skipped).toBe(2);
  });

  it("needs the sheet to start at charge", () => {
    expect(plotSteps([row("b", { kind: "BT", probe: "BT", c: 150 })], ["heat"], places)).toBeNull();
    expect(plotSteps([], ["heat"], places)).toBeNull();
  });
});
