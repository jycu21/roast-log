import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";

import type { Machine } from "../../../../entities/roast/machine";
import type { ResolvedStep } from "../../../../entities/roast/resolve-plan";
import type { RoastEvent } from "../../../../shared/api/contracts";
import { buildRunSheet, type RunSheet } from "../../lib/run-sheet";
import { ActiveRunSheet } from "./active-run-sheet";

/**
 * Executing a plan on a machine that is not a Kaleido.
 *
 * The run sheet renders whatever channels the ACCEPTED PLAN's machine snapshot
 * declares. If any assumption about Heat, Air or Drum has crept back into the
 * operational screen, this fails — which is the whole reason it exists.
 */

const CUSTOM: Pick<Machine, "controlChannels"> = {
  controlChannels: [
    {
      id: "gas",
      role: "ENERGY_INPUT",
      label: "Gas",
      unit: "KPA",
      min: 0,
      max: 5,
      increment: 0.1,
      ordinal: 1,
    },
    {
      id: "damper",
      role: "AIRFLOW",
      label: "Damper",
      unit: "OTHER",
      min: 0,
      max: 10,
      increment: 1,
      ordinal: 2,
    },
    {
      id: "drum-rpm",
      role: "AGITATION",
      label: "Drum RPM",
      unit: "RPM",
      min: 20,
      max: 90,
      increment: 5,
      ordinal: 3,
    },
  ],
};

const SEQUENCE: ResolvedStep[] = [
  {
    stepId: "preheat",
    stage: "Preheat",
    trigger: {
      kind: "SENSOR_VALUE",
      sensorId: "bt",
      unit: "CELSIUS",
      value: { value: 220, source: "MACHINE_DEFAULT" },
    },
    // No damper setpoint: this step deliberately leaves that channel alone.
    setpoints: [
      { channelId: "gas", value: 2.5 },
      { channelId: "drum-rpm", value: 60 },
    ],
  },
  {
    stepId: "charge",
    stage: "Charge",
    trigger: { kind: "TIME", atSeconds: { value: 0, source: "MACHINE_DEFAULT" } },
    setpoints: [
      { channelId: "gas", value: 3 },
      { channelId: "damper", value: 4 },
      { channelId: "drum-rpm", value: 70 },
    ],
  },
  {
    stepId: "fc",
    stage: "First crack",
    trigger: { kind: "ROAST_EVENT", event: "FIRST_CRACK_START" },
    setpoints: [{ channelId: "gas", value: 1 }],
  },
] as unknown as ResolvedStep[];

const sheet = (): RunSheet =>
  buildRunSheet({
    plan: {
      chargeBias: "STANDARD",
      cupGoal: "OMNI",
      chargeTempC: { low: "211", high: "211" },
      drying: { low: "5:15", high: "5:35" },
      maillard: { low: "3:05", high: "3:25" },
      firstCrackProjected: { low: "8:20", high: "9:00" },
      development: { low: "1:15", high: "1:30" },
      deltaBtC: { low: "6", high: "7" },
      saved: true,
    },
    machine: CUSTOM,
    sequence: SEQUENCE,
    lotName: "Las Brisas",
    batch: "07",
  });

const draw = (events: RoastEvent[] = []) =>
  render(
    <ActiveRunSheet
      sheet={sheet()}
      sequence={SEQUENCE}
      context={{
        machineName: "Custom drum",
        profileLabel: "Custom drum · 1000 g batch profile",
        plannedGrams: 1000,
        basis: {
          kind: "REFERENCE",
          headline: "Reference",
          detail: "Starting from Roast 12",
        },
      }}
      events={events}
      startedInUi={true}
      onRecord={() => undefined}
      onExit={() => undefined}
      onFinish={() => undefined}
      recording={null}
      error={null}
    />,
  );

describe("a run sheet for a machine that is not a Kaleido", () => {
  it("draws the plan's own control channels and none of the M10's", () => {
    draw();
    const plan = screen.getByRole("region", { name: "Every step" });
    for (const own of ["Gas", "Damper", "Drum RPM"])
      expect(within(plan).getByText(own)).toBeInTheDocument();
    for (const absent of ["Heat", "Air"])
      expect(within(plan).queryByText(absent)).toBeNull();
  });

  it("renders a channel the step does not set as an em dash, never zero", () => {
    draw();
    const plan = screen.getByRole("region", { name: "Every step" });
    const preheat = plan.querySelector('[data-step="preheat"]')!;
    expect(preheat.querySelector('[data-channel="gas"]')).toHaveTextContent(
      "2.5 kPa",
    );
    // "Leave the damper where it is" and "set the damper to 0" are different
    // instructions, and the sheet must not render them alike.
    expect(preheat.querySelector('[data-channel="damper"]')).toHaveTextContent(
      "—",
    );
    expect(preheat.querySelector('[data-channel="damper"]')).not.toHaveTextContent(
      "0",
    );
  });

  it("carries each channel's configured unit", () => {
    draw();
    const plan = screen.getByRole("region", { name: "Every step" });
    const charge = plan.querySelector('[data-step="charge"]')!;
    expect(charge.querySelector('[data-channel="drum-rpm"]')).toHaveTextContent(
      "70 RPM",
    );
    // OTHER carries no suffix; a bare 4 is what the machine was configured to
    // mean.
    expect(charge.querySelector('[data-channel="damper"]')).toHaveTextContent("4");
  });
});

describe("focus and overview together", () => {
  it("keeps the whole accepted plan on the page beside the current step", () => {
    draw();
    expect(
      screen.getByRole("region", { name: "Ready to charge" }),
    ).toBeInTheDocument();
    const plan = screen.getByRole("region", { name: "Every step" });
    expect(plan.querySelectorAll("[data-step]")).toHaveLength(3);
  });

  it("marks exactly one row as current and keeps completed rows readable", () => {
    draw();
    const plan = screen.getByRole("region", { name: "Every step" });
    expect(plan.querySelectorAll('[data-row-state="current"]')).toHaveLength(1);
    expect(
      plan.querySelector('[data-step="preheat"]')?.getAttribute("data-row-state"),
    ).toBe("current");
    // Everything after is upcoming, and nothing is removed from the table.
    expect(plan.querySelectorAll('[data-row-state="upcoming"]')).toHaveLength(2);
  });

  it("names the plan's basis once, without a source badge per value", () => {
    draw();
    expect(document.querySelector("[data-run-basis]")).toHaveTextContent(
      "Reference",
    );
    expect(document.querySelector("[data-run-basis]")).toHaveTextContent(
      "Starting from Roast 12",
    );
    for (const badge of [/^AUTHORED$/, /^CALCULATED$/, /^COPIED/])
      expect(screen.queryByText(badge)).toBeNull();
  });

  it("states the pre-charge context from the accepted plan", () => {
    draw();
    const ready = screen.getByRole("region", { name: "Ready to charge" });
    expect(within(ready).getByText("Las Brisas")).toBeInTheDocument();
    expect(
      within(ready).getByText("Custom drum · 1000 g batch profile"),
    ).toBeInTheDocument();
    expect(within(ready).getByText("1000 g")).toBeInTheDocument();
    // The charge target the plan actually named.
    expect(within(ready).getByText("Charge target")).toBeInTheDocument();
    expect(ready.textContent).toMatch(/211/);
  });
});

describe("what the sheet refuses to claim", () => {
  it("shows no expected time and no trajectory, because the plan has neither", () => {
    draw();
    // Scoped to the two surfaces a step's own expectation would appear on. The
    // plan's "Expected phases" block is a different claim — those are windows
    // the plan really set, not a per-step schedule — and it stays.
    const focus = screen.getByRole("region", { name: "Ready to charge" });
    const plan = screen.getByRole("region", { name: "Every step" });
    for (const surface of [focus, plan])
      for (const absent of [
        /expected/i,
        /trajectory/i,
        /running (early|late)/i,
        /ahead of/i,
        /behind schedule/i,
      ])
        expect(surface.textContent).not.toMatch(absent);
  });

  it("shows no elapsed time before charge", () => {
    draw();
    expect(screen.getByTestId("elapsed")).toHaveTextContent("—");
    expect(screen.getByTestId("elapsed")).not.toHaveTextContent("0:00");
  });

  it("renders a roast-event cue in the operator's words, not the enum's", () => {
    draw();
    const plan = screen.getByRole("region", { name: "Every step" });
    const fc = plan.querySelector('[data-step="fc"]')!;
    expect(fc.textContent).toMatch(/first crack/i);
    expect(fc.textContent).not.toMatch(/FIRST_CRACK_START/);
  });
});
