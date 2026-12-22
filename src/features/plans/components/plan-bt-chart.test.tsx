import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
    expect(marks.map((m) => [m.c, m.label, m.focus, !!m.step])).toEqual([
      [150, "Heat 60 → 55", false, false],
      [160, "New step 160 °C", true, true],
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

  it("divides the phases where the plan expects dry end and first crack", () => {
    const diff = diffRunSheet(source, plan, columnsOf(controls));
    const { container } = render(<PlanBtChart rows={plan} sourceRows={source} sourceName="the profile" roast={null} expected={{ dryEnd: 155, firstCrack: 165 }}
      controls={controls} diffs={diff.rows} selected={null} compact={false} />);
    const words = [...container.querySelectorAll("text")].map((t) => t.textContent);
    expect(words).toEqual(expect.arrayContaining(["DRY END", "FC", "Drying", "Maillard"]));
    expect(screen.getByText(/Dry end and first crack are where you expect them\./)).toBeInTheDocument();
  });

  it("zooms in on the selected step, moves along BT, and shows it all again", async () => {
    const user = userEvent.setup();
    const diff = diffRunSheet(source, plan, columnsOf(controls));
    const { container } = render(<PlanBtChart rows={plan} sourceRows={source} sourceName="the profile" roast={null} controls={controls}
      diffs={diff.rows} selected="n" compact={false} />);
    const bar = within(screen.getByRole("group", { name: "Zoom the chart along BT" }));
    const ticks = () => [...container.querySelectorAll("svg text")].map((t) => t.textContent).filter((t) => /^\d+$/.test(t ?? ""));
    expect(bar.getByText("all of BT")).toBeInTheDocument();
    expect(bar.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    expect(screen.getByText("CHARGE")).toBeInTheDocument();

    // The chart runs 145–175 °C. The selected step covers 160–170, so zooming in centres on 165, down to the 12 °C least.
    await user.click(bar.getByRole("button", { name: "Zoom in on the selected step" }));
    await user.click(bar.getByRole("button", { name: "Zoom in on the selected step" }));
    expect(bar.getByText("159–171 °C")).toBeInTheDocument();
    expect(bar.getByRole("button", { name: "Zoom in on the selected step" })).toBeDisabled();
    expect(screen.queryByText("CHARGE")).not.toBeInTheDocument();
    expect(ticks().length).toBeGreaterThan(2);
    expect(ticks().every((t) => Number(t) >= 159 && Number(t) <= 171)).toBe(true);

    await user.click(bar.getByRole("button", { name: "Move to lower BT" }));
    expect(bar.getByText("155–167 °C")).toBeInTheDocument();
    await user.click(bar.getByRole("button", { name: "Show all" }));
    expect(bar.getByText("all of BT")).toBeInTheDocument();
    expect(screen.getByText("CHARGE")).toBeInTheDocument();
  });
});
