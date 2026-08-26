import { describe, expect, it } from "vitest";

import { applyCorrections, type ControlStep } from "./control-sequence";

/** The clock position of a TIME trigger, or null when it runs on a cue. */
const triggerTime = (step: ControlStep): number | null =>
  step.trigger.kind === "TIME" ? (step.trigger.atSeconds.value ?? null) : null;

describe("control sequence", () => {
  it("expresses a machine with no agitation channel", () => {
    const step: ControlStep = {
      stepId: "s1",
      stage: "Charge",
      trigger: { kind: "TIME", atSeconds: { value: 0, source: "STARTING_GUESS" } },
      setpoints: [
        { channelId: "element", value: 70 },
        { channelId: "blower", value: 85 },
      ],
    };
    expect(step.setpoints).toHaveLength(2); // no drum field exists to be null
  });

  it("expresses a machine with two energy inputs, with no new fields", () => {
    const step: ControlStep = {
      stepId: "s9",
      stage: "Dry end",
      trigger: { kind: "ROAST_EVENT", event: "DRY_END" },
      setpoints: [
        { channelId: "radiant", value: 40 },
        { channelId: "convective", value: 80 },
        { channelId: "airflow", value: 45 },
      ],
    };
    expect(step.setpoints.filter((s) => s.channelId !== "airflow")).toHaveLength(2);
  });

  it("applies a timing correction by stepId, not by stage text", () => {
    const plan: ControlStep[] = [
      { stepId: "s13", stage: "Approaching FC", trigger: { kind: "TIME", atSeconds: { value: 460, source: "STARTING_GUESS" } }, setpoints: [] },
    ];
    const out = applyCorrections(plan, [
      { kind: "STEP_TIMING_CHANGE", stepId: "s13", deltaSeconds: 20 },
    ]);
    expect(triggerTime(out.sequence[0]!)).toBe(480);
  });

  it("applies a setpoint correction to any channel", () => {
    const plan: ControlStep[] = [
      {
        stepId: "s9",
        stage: "Dry end",
        trigger: { kind: "ROAST_EVENT", event: "DRY_END" },
        setpoints: [{ channelId: "convective", value: 80 }],
      },
    ];
    const out = applyCorrections(plan, [
      { kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s9", channelId: "convective", actualValue: 90 },
    ]);
    expect(out.sequence[0]!.setpoints[0]!.value).toBe(90);
  });

  it("never materialises OTHER — it asks", () => {
    const out = applyCorrections([], [
      { kind: "OTHER", note: "opened the door a crack" },
    ]);
    expect(out.needsConfirmation).toHaveLength(1);
    expect(out.sequence).toEqual([]);
  });

  it("does not re-target a correction when a stage is renamed", () => {
    const plan: ControlStep[] = [
      { stepId: "s13", stage: "Approaching first crack", trigger: { kind: "TIME", atSeconds: { value: 460, source: "STARTING_GUESS" } }, setpoints: [] },
    ];
    const out = applyCorrections(plan, [
      { kind: "STEP_TIMING_CHANGE", stepId: "s13", deltaSeconds: 20 },
    ]);
    expect(triggerTime(out.sequence[0]!)).toBe(480); // stage text changed; stepId did not
  });

  it("asks rather than guessing when a correction names a step that is gone", () => {
    const plan: ControlStep[] = [
      { stepId: "s13", stage: "Approaching FC", trigger: { kind: "TIME", atSeconds: { value: 460, source: "STARTING_GUESS" } }, setpoints: [] },
    ];
    const out = applyCorrections(plan, [
      { kind: "STEP_TIMING_CHANGE", stepId: "s99", deltaSeconds: 20 },
    ]);
    expect(out.needsConfirmation).toHaveLength(1);
    expect(out.sequence).toEqual(plan);
  });

  it("asks rather than guessing when a correction names a channel that is gone", () => {
    const plan: ControlStep[] = [
      {
        stepId: "s9",
        stage: "Dry end",
        trigger: { kind: "ROAST_EVENT", event: "DRY_END" },
        setpoints: [{ channelId: "convective", value: 80 }],
      },
    ];
    const out = applyCorrections(plan, [
      { kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s9", channelId: "drum", actualValue: 90 },
    ]);
    expect(out.needsConfirmation).toHaveLength(1);
    expect(out.sequence[0]!.setpoints[0]!.value).toBe(80);
  });

  it("carries a drop timing change without touching the sequence", () => {
    const plan: ControlStep[] = [
      { stepId: "s13", stage: "Approaching FC", trigger: { kind: "TIME", atSeconds: { value: 460, source: "STARTING_GUESS" } }, setpoints: [] },
    ];
    const out = applyCorrections(plan, [
      { kind: "DROP_TIMING_CHANGE", deltaSeconds: -15 },
    ]);
    expect(out.sequence).toEqual(plan);
    expect(out.dropDeltaSeconds).toBe(-15);
  });

  it("does not mutate the plan it was given", () => {
    const plan: ControlStep[] = [
      {
        stepId: "s13",
        stage: "Approaching FC",
        trigger: { kind: "TIME", atSeconds: { value: 460, source: "STARTING_GUESS" } },
        setpoints: [{ channelId: "heater", value: 40 }],
      },
    ];
    applyCorrections(plan, [
      { kind: "STEP_TIMING_CHANGE", stepId: "s13", deltaSeconds: 20 },
      { kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s13", channelId: "heater", actualValue: 55 },
    ]);
    expect(triggerTime(plan[0]!)).toBe(460);
    expect(plan[0]!.setpoints[0]!.value).toBe(40);
  });

  it("applies several corrections to one step in order", () => {
    const plan: ControlStep[] = [
      { stepId: "s13", stage: "Approaching FC", trigger: { kind: "TIME", atSeconds: { value: 460, source: "STARTING_GUESS" } }, setpoints: [] },
    ];
    const out = applyCorrections(plan, [
      { kind: "STEP_TIMING_CHANGE", stepId: "s13", deltaSeconds: 20 },
      { kind: "STEP_TIMING_CHANGE", stepId: "s13", deltaSeconds: -5 },
    ]);
    expect(triggerTime(out.sequence[0]!)).toBe(475);
  });

  it("cannot shift a step that never had a time", () => {
    // atSeconds null means "on a cue, not a clock". +20s onto a cue is meaningless.
    const plan: ControlStep[] = [
      { stepId: "s9", stage: "Dry end", trigger: { kind: "ROAST_EVENT", event: "DRY_END" }, setpoints: [] },
    ];
    const out = applyCorrections(plan, [
      { kind: "STEP_TIMING_CHANGE", stepId: "s9", deltaSeconds: 20 },
    ]);
    expect(triggerTime(out.sequence[0]!)).toBeNull();
    expect(out.needsConfirmation).toHaveLength(1);
  });
});
