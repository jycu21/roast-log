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
    // against, not what today's baselines would produce.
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
    // A phase-fraction cue carries its phase. `MAILLARD 0.45` is 45% through
    // the configured dry-end→FC sensor span, not 45% of Maillard's elapsed
    // time, and the operator cannot check the number without knowing which.
    expect(out.rows[0]!.condition).toBe("BT ~178° · 45% through Maillard range");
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

describe("a derived row says what it rests on", () => {
  const maillardStep = (stepId: string, fraction: number) => ({
    stepId,
    stage: "Maillard",
    trigger: { kind: "PHASE_FRACTION" as const, phase: "MAILLARD" as const, fraction: { value: fraction, source: "STARTING_GUESS" as const } },
    setpoints: [],
  });

  const cue = (stepId: string, value: number, source: "STARTING_GUESS" | "MEASURED" | "CALCULATED", inputSources: ("STARTING_GUESS" | "MEASURED")[]) => ({
    stepId,
    kind: "TEMPERATURE" as const,
    sensorId: "beadProbe",
    value,
    source,
    inputs: [
      { name: "dryEndTempC", value: 165, source: inputSources[0]! },
      { name: "firstCrackTempC", value: 193, source: inputSources[1]! },
    ],
  });

  it("marks interpolated rows as resting on a starting guess", () => {
    const out = projectRunSheet(M10_CONFIG, [maillardStep("s10", 0.2), maillardStep("s11", 0.45)], [
      cue("s10", 170.6, "STARTING_GUESS", ["STARTING_GUESS", "STARTING_GUESS"]),
      cue("s11", 177.6, "STARTING_GUESS", ["STARTING_GUESS", "STARTING_GUESS"]),
    ]);
    for (const row of out.rows) expect(row.conditionSource).toBe("STARTING_GUESS");
  });

  it("names which baselines are unmeasured, once, at the top of the sheet", () => {
    const out = projectRunSheet(M10_CONFIG, [maillardStep("s10", 0.2), maillardStep("s11", 0.45)], [
      cue("s10", 170.6, "STARTING_GUESS", ["STARTING_GUESS", "STARTING_GUESS"]),
      cue("s11", 177.6, "STARTING_GUESS", ["STARTING_GUESS", "STARTING_GUESS"]),
    ]);
    expect(out.unmeasuredBaselines).toEqual(["dry end", "first crack"]);
  });

  it("upgrades a row once both its baselines are real", () => {
    const out = projectRunSheet(M10_CONFIG, [maillardStep("s11", 0.45)], [
      cue("s11", 178.5, "CALCULATED", ["MEASURED", "MEASURED"]),
    ]);
    expect(out.rows[0]!.conditionSource).toBe("CALCULATED");
    expect(out.unmeasuredBaselines).toEqual([]);
  });

  it("still names an baseline that is only half measured", () => {
    const out = projectRunSheet(M10_CONFIG, [maillardStep("s11", 0.45)], [
      cue("s11", 177.6, "STARTING_GUESS", ["MEASURED", "STARTING_GUESS"]),
    ]);
    expect(out.unmeasuredBaselines).toEqual(["first crack"]);
    expect(out.rows[0]!.conditionSource).toBe("STARTING_GUESS");
  });

  it("gives a roast event no source, because it has no number", () => {
    const out = projectRunSheet(M10_CONFIG, [
      { stepId: "s14", stage: "First crack", trigger: { kind: "ROAST_EVENT", event: "FIRST_CRACK_START" }, setpoints: [] },
    ]);
    expect(out.rows[0]!.conditionSource).toBeNull();
  });

  it("carries a trigger's own source when it has a number of its own", () => {
    const out = projectRunSheet(M10_CONFIG, [
      { stepId: "s3", stage: "End soak", trigger: { kind: "TIME_WINDOW", seconds: { value: { min: 15, max: 20 }, source: "STARTING_GUESS" } }, setpoints: [] },
    ]);
    expect(out.rows[0]!.conditionSource).toBe("STARTING_GUESS");
  });
});
