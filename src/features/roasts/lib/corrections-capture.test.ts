import { describe, expect, it } from "vitest";

import { M10_CONFIG } from "../../../entities/roast/machine";
import {
  channelOptionsFor,
  correctionsFromAnswer,
  describeCorrections,
  type CorrectionAnswer,
} from "./corrections-capture";

describe("three states, all different facts", () => {
  it("leaves corrections null while the question is unanswered", () => {
    expect(correctionsFromAnswer({ asked: false, deviated: null, entries: [] })).toBeNull();
  });

  it("records an explicit 'no changes' as an empty list", () => {
    // [] is a POSITIVE fact: the roaster confirmed it ran to plan. Defaulting
    // to it would file every unanswered roast as textbook, then feed those
    // invented clean runs into the evidence that promotes machine defaults.
    expect(correctionsFromAnswer({ asked: true, deviated: false, entries: [] })).toEqual([]);
  });

  it("records what actually changed", () => {
    const answer: CorrectionAnswer = {
      asked: true,
      deviated: true,
      entries: [{ kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s13", channelId: "heater", actualValue: 45 }],
    };
    expect(correctionsFromAnswer(answer)).toEqual([
      { kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s13", channelId: "heater", actualValue: 45 },
    ]);
  });

  it("does not silently turn 'yes, but I listed nothing' into a clean roast", () => {
    // Saying deviations happened and naming none is an unfinished answer, not
    // a confirmation that none happened.
    expect(correctionsFromAnswer({ asked: true, deviated: true, entries: [] })).toBeNull();
  });

  it("says the three states apart in words", () => {
    expect(describeCorrections(null)).toMatch(/not recorded/i);
    expect(describeCorrections([])).toMatch(/followed its plan/i);
    expect(describeCorrections([{ kind: "DROP_TIMING_CHANGE", deltaSeconds: -15 }])).toMatch(/1 change/i);
  });
});

describe("the form offers only what this machine has", () => {
  it("offers the machine's own channels, by id and label", () => {
    expect(channelOptionsFor(M10_CONFIG)).toEqual([
      { channelId: "heater", label: "Heat" },
      { channelId: "airflow", label: "Air" },
      { channelId: "drum", label: "Drum" },
    ]);
  });

  it("offers no drum on a machine without one", () => {
    const fluidBed = {
      ...M10_CONFIG,
      controlChannels: M10_CONFIG.controlChannels.filter((c) => c.id !== "drum"),
    };
    expect(channelOptionsFor(fluidBed).map((o) => o.channelId)).toEqual(["heater", "airflow"]);
  });

  it("offers both energy channels on a machine with two", () => {
    const hybrid = {
      ...M10_CONFIG,
      controlChannels: [
        { id: "radiant", role: "ENERGY_INPUT" as const, label: "Radiant", unit: "PERCENT" as const, min: 0, max: 100, increment: 10, ordinal: 1 },
        { id: "convective", role: "ENERGY_INPUT" as const, label: "Convective", unit: "PERCENT" as const, min: 0, max: 100, increment: 10, ordinal: 2 },
      ],
    };
    expect(channelOptionsFor(hybrid).map((o) => o.label)).toEqual(["Radiant", "Convective"]);
  });

  it("orders the options as the run sheet orders its columns", () => {
    const shuffled = {
      ...M10_CONFIG,
      controlChannels: [...M10_CONFIG.controlChannels].reverse(),
    };
    expect(channelOptionsFor(shuffled).map((o) => o.channelId)).toEqual(["heater", "airflow", "drum"]);
  });
});
