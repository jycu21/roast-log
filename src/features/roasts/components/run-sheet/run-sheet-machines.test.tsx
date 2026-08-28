import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";

import { M10_CONFIG, type Machine } from "../../../../entities/roast/machine";
import { authoredStartingProfiles } from "../../../../entities/roast/batch-profile";
import { CUP_GOAL_OFFSETS } from "../../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../../entities/roast/generic-v1";
import { resolvePlan as resolveMachinePlan } from "../../../../entities/roast/resolve-plan";
import { planDefaults, resolvePlan } from "../../lib/roast-plan";
import { buildRunSheet } from "../../lib/run-sheet";
import { RunSheetView } from "./run-sheet";

/**
 * THREE MACHINES, ONE COMPONENT PATH.
 *
 * If RunSheetView still holds any assumption about Heat/Air/Drum, one of these
 * fails. That is the whole point: the columns are the machine's, and the
 * renderer knows nothing about roasting.
 */
const PROFILE = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 600,
)!;

const sheetFor = (machine: Machine) => {
  const profile = { ...PROFILE, machineId: machine.name };
  const resolved = resolveMachinePlan({
    machine: M10_CONFIG,
    profile,
    chargeBias: "STANDARD",
    earlyEnergyBias: "STANDARD",
    cupGoal: CUP_GOAL_OFFSETS.OMNI,
    heuristic: GENERIC_V1,
  });

  // The sequence keeps the M10's channel ids; the MACHINE decides which of
  // them become columns. A machine with no drum simply has no drum column,
  // and its rows show a dash where that channel would have been.
  return buildRunSheet({
    plan: resolvePlan(planDefaults(profile), profile)!,
    machine,
    sequence: resolved.resolvedSequence,
    cues: resolved.resolvedCues,
    lotName: "Kenya Kiambu AA",
  });
};

const headers = () =>
  screen
    .getAllByText(
      (_, element) =>
        element?.className.includes("tracking-caps-md") === true &&
        element.parentElement?.className.includes("grid gap-4") === true,
    )
    .map((el) => el.textContent);

const FLUID_BED: Machine = {
  ...M10_CONFIG,
  name: "Hypothetical fluid-bed",
  controlChannels: [
    { id: "element", role: "ENERGY_INPUT", label: "Element", unit: "PERCENT", min: 0, max: 100, increment: 1, ordinal: 1 },
    { id: "blower", role: "AIRFLOW", label: "Blower", unit: "PERCENT", min: 0, max: 100, increment: 1, ordinal: 2 },
  ],
};

const HYBRID: Machine = {
  ...M10_CONFIG,
  name: "Hypothetical hybrid",
  controlChannels: [
    { id: "radiant", role: "ENERGY_INPUT", label: "Radiant", unit: "PERCENT", min: 0, max: 100, increment: 10, ordinal: 1 },
    { id: "convective", role: "ENERGY_INPUT", label: "Convective", unit: "PERCENT", min: 0, max: 100, increment: 10, ordinal: 2 },
    { id: "airflow", role: "AIRFLOW", label: "Air", unit: "PERCENT", min: 0, max: 100, increment: 5, ordinal: 3 },
  ],
};

describe("the run sheet renders whatever the machine has", () => {
  it("renders Heat, Air and Drum for the M10", () => {
    render(<RunSheetView sheet={sheetFor(M10_CONFIG)} onDismiss={() => {}} />);
    expect(headers()).toEqual(["Heat", "Air", "Drum"]);
  });

  it("renders Element and Blower for a machine with no agitation channel", () => {
    render(<RunSheetView sheet={sheetFor(FLUID_BED)} onDismiss={() => {}} />);
    expect(headers()).toEqual(["Element", "Blower"]);
    expect(screen.queryByText("Drum")).toBeNull();
  });

  it("renders BOTH energy channels for a machine that has two", () => {
    // A role-to-column map would collapse these into one "Heat" column and
    // rebuild exactly the M10-shaped table the model exists to stop assuming.
    render(<RunSheetView sheet={sheetFor(HYBRID)} onDismiss={() => {}} />);
    expect(headers()).toEqual(["Radiant", "Convective", "Air"]);
  });

  it("gives every row exactly as many cells as the machine has channels", () => {
    for (const machine of [M10_CONFIG, FLUID_BED, HYBRID]) {
      const sheet = sheetFor(machine);
      for (const row of sheet.rows)
        expect(row.cells).toHaveLength(machine.controlChannels.length);
    }
  });

  it("shows a dash, never a zero, where a channel is left alone", () => {
    const sheet = sheetFor(M10_CONFIG);
    const preheat = sheet.rows.find((r) => r.stage === "Preheat")!;
    expect(preheat.cells[0]!.text).toBe("—");
    const drop = sheet.rows.find((r) => r.stage === "Drop")!;
    expect(drop.cells[0]!.text).toBe("0");
  });

  it("prints the drum in RPM, not as a percentage", () => {
    render(<RunSheetView sheet={sheetFor(M10_CONFIG)} onDismiss={() => {}} />);
    expect(within(screen.getByRole("dialog")).getAllByText("80 RPM").length).toBeGreaterThan(0);
  });
});
