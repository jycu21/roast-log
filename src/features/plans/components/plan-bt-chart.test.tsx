import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { diffRunSheet } from "../../../entities/run-sheet/run-sheet";
import { columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { plotSteps } from "../../../entities/run-sheet/bt-plot";
import { PlanBtChart, chartMarks } from "./plan-bt-chart";

const controls: RoasterControl[] = [
  { id: "heat", name: "Heat %", unit: "%", min: 0, max: 100, step: 1 },
  { id: "air", name: "Air %", unit: "%", min: 0, max: 100, step: 1 },
];
const row = (id: string, time: RunSheetRow["time"], settings: RunSheetRow["settings"] = {}): RunSheetRow =>
  ({ id, time, stage: "", watchFor: "", settings });
const bt = (id: string, c: number, settings: RunSheetRow["settings"] = {}) => row(id, { kind: "BT", probe: "BT", c }, settings);
const source = [row("ch", { kind: "CHARGE" }, { heat: 70, air: 30 }), bt("a", 150, { heat: 60 }), bt("b", 170, { air: 50 })];
const plan = [row("ch", { kind: "CHARGE" }, { heat: 70, air: 30 }), bt("a", 150, { heat: 55 }), bt("n", 160, { heat: 50 }), bt("b", 170, { air: 50 })];
const places = { turn: null, dryEnd: null, firstCrack: null, drop: null };

describe("the plan's chart by BT", () => {
  it("marks each changed setting with what it was, and a new step as new", () => {
    const diff = diffRunSheet(source, plan, columnsOf(controls));
    const marks = chartMarks(diff.rows, plotSteps(plan, ["heat", "air"], places)!.steps, controls, "n");
    expect(marks.map((m) => [m.c, m.label, m.focus])).toEqual([
      [150, "Heat 55 · was 60", false],
      [160, "New step at 160 °C", true],
    ]);
  });

  it("draws the plan over the sheet it started from, with the changes counted", () => {
    const diff = diffRunSheet(source, plan, columnsOf(controls));
    render(<PlanBtChart rows={plan} sourceRows={source} sourceName="the profile" roast={null} controls={controls}
      diffs={diff.rows} selected={null} compact={false} />);
    expect(screen.getByText("Started from the profile")).toBeInTheDocument();
    expect(screen.getByText("2 changes marked")).toBeInTheDocument();
    expect(screen.getByLabelText("Show the profile")).toBeChecked();
  });
});
