import { describe, expect, it } from "vitest";

import { M10_CONFIG, type Machine } from "../../../entities/roast/machine";
import { projectRunSheet } from "./run-sheet-columns";

const machine = (over: Partial<Machine>): Machine => ({ ...M10_CONFIG, ...over });

const FLUID_BED = machine({
  name: "Hypothetical fluid-bed",
  controlChannels: [
    { id: "element", role: "ENERGY_INPUT", label: "Element", unit: "PERCENT", min: 0, max: 100, increment: 1, ordinal: 1 },
    { id: "blower", role: "AIRFLOW", label: "Blower", unit: "PERCENT", min: 0, max: 100, increment: 1, ordinal: 2 },
  ],
});

const TWO_ELEMENT = machine({
  name: "Hypothetical hybrid",
  controlChannels: [
    { id: "radiant", role: "ENERGY_INPUT", label: "Radiant", unit: "PERCENT", min: 0, max: 100, increment: 10, ordinal: 1 },
    { id: "convective", role: "ENERGY_INPUT", label: "Convective", unit: "PERCENT", min: 0, max: 100, increment: 10, ordinal: 2 },
    { id: "airflow", role: "AIRFLOW", label: "Air", unit: "PERCENT", min: 0, max: 100, increment: 5, ordinal: 3 },
  ],
});

const step = (stepId: string, setpoints: { channelId: string; value: number | null }[]) => ({
  stepId,
  stage: stepId,
  trigger: { kind: "MANUAL_CUE" as const, label: "when it looks right" },
  setpoints,
});

describe("columns come from the machine, not from the rows", () => {
  it("renders one column per channel the M10 exposes", () => {
    const out = projectRunSheet(M10_CONFIG, []);
    expect(out.columns.map((c) => c.label)).toEqual(["Heat", "Air", "Drum"]);
  });

  it("renders two columns for a machine with no agitation channel", () => {
    const out = projectRunSheet(FLUID_BED, []);
    expect(out.columns.map((c) => c.label)).toEqual(["Element", "Blower"]);
    expect(out.columns.some((c) => /drum/i.test(c.label))).toBe(false);
  });

  it("renders BOTH energy channels for a machine that has two", () => {
    // The role is a coarse hint, not an identity. Collapsing two ENERGY_INPUT
    // channels into one "Heat" column would rebuild the M10-shaped table the
    // whole model exists to stop assuming.
    const out = projectRunSheet(TWO_ELEMENT, []);
    expect(out.columns.map((c) => c.label)).toEqual(["Radiant", "Convective", "Air"]);
  });

  it("orders columns by ordinal, not by label or role", () => {
    const shuffled = machine({
      controlChannels: [
        { id: "drum", role: "AGITATION", label: "Drum", unit: "RPM", min: null, max: null, increment: 10, ordinal: 3 },
        { id: "heater", role: "ENERGY_INPUT", label: "Heat", unit: "PERCENT", min: 0, max: 100, increment: 5, ordinal: 1 },
        { id: "airflow", role: "AIRFLOW", label: "Air", unit: "PERCENT", min: 0, max: 100, increment: 5, ordinal: 2 },
      ],
    });
    expect(projectRunSheet(shuffled, []).columns.map((c) => c.label)).toEqual(["Heat", "Air", "Drum"]);
  });

  it("keeps a column the rows never fill", () => {
    // Preheat sets no heater value. Deriving columns by unioning non-null row
    // values would delete the Heat column and with it the fact that this step
    // deliberately leaves the heater alone.
    const out = projectRunSheet(M10_CONFIG, [
      step("s1", [
        { channelId: "heater", value: null },
        { channelId: "airflow", value: 20 },
        { channelId: "drum", value: 80 },
      ]),
    ]);
    expect(out.columns.map((c) => c.label)).toEqual(["Heat", "Air", "Drum"]);
    expect(out.rows[0]!.cells[0]).toMatchObject({ channelId: "heater", text: "—" });
  });
});

describe("cells match by channelId", () => {
  it("puts each setpoint under its own channel, whatever order it arrives in", () => {
    const out = projectRunSheet(M10_CONFIG, [
      step("s2", [
        { channelId: "drum", value: 80 },
        { channelId: "heater", value: 40 },
        { channelId: "airflow", value: 10 },
      ]),
    ]);
    expect(out.rows[0]!.cells.map((c) => c.channelId)).toEqual(["heater", "airflow", "drum"]);
    expect(out.rows[0]!.cells.map((c) => c.text)).toEqual(["40", "10", "80 RPM"]);
  });

  it("does NOT match by role", () => {
    // Two ENERGY_INPUT channels make role ambiguous by construction.
    const out = projectRunSheet(TWO_ELEMENT, [
      step("s1", [
        { channelId: "radiant", value: 40 },
        { channelId: "convective", value: 80 },
        { channelId: "airflow", value: 45 },
      ]),
    ]);
    expect(out.rows[0]!.cells.map((c) => c.text)).toEqual(["40", "80", "45"]);
  });

  it("leaves a channel this step does not mention blank, not zero", () => {
    const out = projectRunSheet(M10_CONFIG, [step("s9", [{ channelId: "heater", value: 80 }])]);
    expect(out.rows[0]!.cells.map((c) => c.text)).toEqual(["80", "—", "—"]);
    expect(out.rows[0]!.cells.map((c) => c.text)).not.toContain("0");
  });

  it("renders an explicit null as a dash, never as zero", () => {
    const out = projectRunSheet(M10_CONFIG, [step("s1", [{ channelId: "heater", value: null }])]);
    expect(out.rows[0]!.cells[0]!.text).toBe("—");
  });

  it("renders a real zero as zero", () => {
    // The Drop step really does set heat to 0. That is not "leave it alone".
    const out = projectRunSheet(M10_CONFIG, [step("s17", [{ channelId: "heater", value: 0 }])]);
    expect(out.rows[0]!.cells[0]!.text).toBe("0");
  });
});

describe("formatting follows the channel's configured unit", () => {
  it("does not print RPM as a percentage", () => {
    const out = projectRunSheet(M10_CONFIG, [step("s2", [{ channelId: "drum", value: 80 }])]);
    expect(out.rows[0]!.cells[2]!.text).toBe("80 RPM");
    expect(out.rows[0]!.cells[2]!.text).not.toBe("80%");
  });

  it("prints a percent channel as a bare number, as the M10 sheet always has", () => {
    const out = projectRunSheet(M10_CONFIG, [step("s2", [{ channelId: "heater", value: 40 }])]);
    expect(out.rows[0]!.cells[0]!.text).toBe("40");
  });

  it("prints a pressure channel in its own unit", () => {
    const gas = machine({
      controlChannels: [
        { id: "gas", role: "ENERGY_INPUT", label: "Gas", unit: "KPA", min: 0, max: 5, increment: 0.1, ordinal: 1 },
      ],
    });
    const out = projectRunSheet(gas, [step("s1", [{ channelId: "gas", value: 2.9 }])]);
    expect(out.rows[0]!.cells[0]!.text).toBe("2.9 kPa");
  });

  it("uses a configured unitLabel over the built-in one", () => {
    const custom = machine({
      controlChannels: [
        { id: "x", role: "OTHER", label: "Damper", unit: "OTHER", unitLabel: "notches", min: null, max: null, increment: 1, ordinal: 1 },
      ],
    });
    const out = projectRunSheet(custom, [step("s1", [{ channelId: "x", value: 3 }])]);
    expect(out.rows[0]!.cells[0]!.text).toBe("3 notches");
  });
});

describe("the trigger is rendered, never recalculated", () => {
  it("prints what the resolved step already says fires it", () => {
    const out = projectRunSheet(M10_CONFIG, [
      {
        stepId: "s11",
        stage: "Mid Maillard",
        trigger: { kind: "PHASE_FRACTION", phase: "MAILLARD", fraction: { value: 0.45, source: "STARTING_GUESS" } },
        setpoints: [],
      },
    ]);
    expect(out.rows[0]!.condition).toMatch(/45%.*maillard/i);
  });

  it("prefers a resolved cue when the plan carries one", () => {
    // Snapshotted at planning time. An old plan must render what it was planned
    // against, not what today's anchors would produce.
    const out = projectRunSheet(
      M10_CONFIG,
      [
        {
          stepId: "s11",
          stage: "Mid Maillard",
          trigger: { kind: "PHASE_FRACTION", phase: "MAILLARD", fraction: { value: 0.45, source: "STARTING_GUESS" } },
          setpoints: [],
        },
      ],
      [{ stepId: "s11", kind: "TEMPERATURE", sensorId: "beadProbe", value: 177.6, source: "STARTING_GUESS", inputs: [] }],
    );
    expect(out.rows[0]!.condition).toBe("BT ~178°");
  });

  it("never derives a condition from the stage name", () => {
    const out = projectRunSheet(M10_CONFIG, [
      {
        stepId: "sX",
        stage: "Mid Maillard",
        trigger: { kind: "ROAST_EVENT", event: "FIRST_CRACK_START", afterSeconds: { value: 20, source: "STARTING_GUESS" } },
        setpoints: [],
      },
    ]);
    // The stage says Maillard; the trigger says first crack + 20 s. The trigger wins.
    expect(out.rows[0]!.condition).toMatch(/first crack/i);
    expect(out.rows[0]!.condition).toMatch(/20/);
  });
});
