import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { ResolvePlanResponse } from "../../../../shared/api/contracts";
import { AcceptedPlan } from "./accepted-plan";
import { IntentionalChange } from "./intentional-change";

/**
 * The accepted plan and the intentional change, against resolve responses.
 *
 * Driven by fixtures rather than by the seeded REST log ON PURPOSE. The planner
 * states these render — a reference copy, a copy carrying an accepted change —
 * are the resolver's to produce, and the rules that produce them are tested
 * beside the resolver. What is tested here is the contract at the boundary:
 * given a response shaped like this, what does the operator read?
 */

const CHANNELS = [
  { id: "heat", label: "Heat", role: "ENERGY_INPUT", unit: "PERCENT", min: 0, max: 100, step: 1, ordinal: 1 },
  { id: "air", label: "Air", role: "AIRFLOW", unit: "PERCENT", min: 0, max: 100, step: 1, ordinal: 2 },
];

/** A machine that exposes neither heat nor air, and two channels of its own. */
const OTHER_CHANNELS = [
  { id: "gas", label: "Gas", role: "ENERGY_INPUT", unit: "KPA", min: 0, max: 5, step: 0.1, ordinal: 1 },
  { id: "damper", label: "Damper", role: "AIRFLOW", unit: "OTHER", min: 0, max: 10, step: 1, ordinal: 2 },
];

const response = (over: Partial<ResolvePlanResponse>): ResolvePlanResponse =>
  ({
    status: "RESOLVED",
    machineBatchProfileId: "Kaleido M10:1000",
    profileRevision: 1,
    cupGoal: "OMNI",
    basis: { kind: "GREEN_RULE_ONLY", chosenByUser: false },
    machineSnapshot: { name: "Kaleido M10", controlChannels: CHANNELS, sensors: [] },
    sameLotPlanBasis: null,
    appliedChange: null,
    startingPoint: null,
    planningUnavailableBecause: null,
    resolvedPlan: {
      resolvedSequence: [
        {
          stepId: "charge",
          stage: "Charge",
          trigger: { kind: "TIME", atSeconds: { value: 0, source: "MACHINE_DEFAULT" } },
          setpoints: [
            { channelId: "heat", value: 85 },
            { channelId: "air", value: 25 },
          ],
        },
        {
          stepId: "soak",
          stage: "Soak",
          trigger: { kind: "TIME_WINDOW", seconds: { value: { min: 40, max: 50 }, source: "MACHINE_DEFAULT" } },
          setpoints: [{ channelId: "heat", value: 70 }],
        },
      ],
      resolvedCharge: { value: 211, sensorId: "bt" },
      resolvedChargeSource: "MACHINE_DEFAULT",
      resolvedTargets: {
        dryingSeconds: { min: 290, max: 320 },
        maillardSeconds: { min: 185, max: 205 },
        developmentSeconds: null,
        deltaBtC: { min: 6, max: 7 },
        sources: {
          dryingSeconds: "MACHINE_DEFAULT",
          maillardSeconds: "MACHINE_DEFAULT",
          developmentSeconds: "MACHINE_DEFAULT",
          deltaBtC: "MACHINE_DEFAULT",
        },
      },
      resolvedSources: [],
      resolvedCues: [],
    },
    ...over,
  }) as unknown as ResolvePlanResponse;

const copiedFrom = (batch: string) =>
  ({
    kind: "COPIED",
    sourceRoastId: "roast-x",
    sourceBatch: batch,
    sourceProfileRevision: 1,
    sourceCupGoal: "OMNI",
  }) as never;

const draw = (over: Partial<ResolvePlanResponse>, intendedChange: string | null = null) =>
  render(
    <AcceptedPlan
      resolution={response(over)}
      lotName="Kenya Kiambu AA"
      profileLabel="Kaleido M10 · 1000 g batch profile"
      intendedChange={intendedChange}
    />,
  );

describe("the accepted plan", () => {
  it("leads with what is about to be run", () => {
    draw({});
    const head = screen.getByRole("region", { name: "What you are about to run" });
    expect(within(head).getByText("Kenya Kiambu AA")).toBeInTheDocument();
    expect(
      within(head).getByText("Kaleido M10 · 1000 g batch profile"),
    ).toBeInTheDocument();
    expect(within(head).getByText("Omni")).toBeInTheDocument();
  });

  /* -- A, B, C, D: the four bases, in the words the operator reads. -------- */

  it("names an exact-coffee reference without calling it a manual choice", () => {
    draw({
      basis: { kind: "COPIED_FROM_REFERENCE", sourceRoastId: "roast-12" },
      sameLotPlanBasis: copiedFrom("12"),
    });
    const basis = document.querySelector("[data-accepted-basis]");
    expect(basis).toHaveTextContent("Reference");
    expect(basis).toHaveTextContent("Starting from Roast 12");
    expect(document.body.textContent).not.toMatch(/chosen manually/i);
  });

  it("names a developed plan and the change that was applied to it", () => {
    draw({
      basis: {
        kind: "COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE",
        sourceRoastId: "roast-12",
      },
      sameLotPlanBasis: copiedFrom("12"),
      appliedChange: { kind: "CHARGE_DELTA_C", value: -2 },
    });
    expect(document.querySelector("[data-accepted-basis]")).toHaveTextContent(
      "Roast 12 + planned change",
    );
    expect(document.querySelector("[data-intentional-change]")).toHaveTextContent(
      "Charge -2°C",
    );
  });

  it("names a cold start as the profile's own plan", () => {
    draw({});
    expect(document.querySelector("[data-accepted-basis]")).toHaveTextContent(
      "New coffee",
    );
    // Nothing was changed on purpose, so nothing claims one was.
    expect(document.querySelector("[data-intentional-change]")).toBeNull();
  });

  it("says a borrowed guess was chosen manually", () => {
    draw({
      basis: { kind: "MANUAL_STARTING_POINT", sourceRoastId: "roast-14" },
      startingPoint: {
        offerable: false,
        history: {
          processLabel: "Honey",
          processRoastedBefore: false,
          processRoastedOnThisProfile: false,
          lotRoastedBefore: false,
          lotRoastedOnThisProfile: false,
        },
        chosen: {
          sourceRoastId: "roast-14",
          sourceBatch: "14",
          sourceLotName: "Las Brisas",
        },
      } as never,
    });
    const basis = document.querySelector("[data-accepted-basis]");
    expect(basis).toHaveTextContent("Borrowed");
    expect(basis).toHaveTextContent("Roast 14");
    expect(basis).toHaveTextContent("chosen manually");
  });

  /* -- E: nothing to accept. ---------------------------------------------- */

  it("refuses to invent a plan for a machine that produces none", () => {
    draw({
      status: "PLANNING_UNAVAILABLE",
      resolvedPlan: null,
      planningUnavailableBecause:
        "No first-roast rule is configured for this machine.",
    });
    expect(
      screen.getByText(/No first-roast rule is configured/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Every step" })).toBeNull();
  });

  /* -- Machine-dynamic columns. ------------------------------------------- */

  it("draws one column per configured control channel, in ordinal order", () => {
    draw({});
    const table = screen.getByRole("region", { name: "Every step" });
    expect(within(table).getByText("Heat")).toBeInTheDocument();
    expect(within(table).getByText("Air")).toBeInTheDocument();
    const charge = table.querySelector('[data-step="charge"]')!;
    expect(charge.querySelector('[data-channel="heat"]')).toHaveTextContent("85");
    expect(charge.querySelector('[data-channel="air"]')).toHaveTextContent("25");
  });

  it("draws a different machine's own channels, with their own units", () => {
    draw({
      machineSnapshot: {
        name: "Custom drum",
        controlChannels: OTHER_CHANNELS,
        sensors: [],
      } as never,
      resolvedPlan: {
        ...response({}).resolvedPlan!,
        resolvedSequence: [
          {
            stepId: "charge",
            stage: "Charge",
            trigger: { kind: "TIME", atSeconds: { value: 0, source: "MACHINE_DEFAULT" } },
            setpoints: [{ channelId: "gas", value: 2.5 }],
          },
        ],
      } as never,
    });
    const table = screen.getByRole("region", { name: "Every step" });
    // Nothing named Heat, Air or Drum: this machine has none.
    for (const absent of ["Heat", "Air", "Drum"])
      expect(within(table).queryByText(absent)).toBeNull();
    expect(within(table).getByText("Gas")).toBeInTheDocument();
    expect(within(table).getByText("Damper")).toBeInTheDocument();
    const charge = table.querySelector('[data-step="charge"]')!;
    expect(charge.querySelector('[data-channel="gas"]')).toHaveTextContent("2.5 kPa");
    // A channel this step does not set reads as "leave it", never as zero.
    expect(charge.querySelector('[data-channel="damper"]')).toHaveTextContent("—");
  });

  /* -- Nothing fabricated. ------------------------------------------------- */

  it("prints an em dash for a window the planner returned as null", () => {
    draw({});
    const targets = screen.getByRole("region", { name: "Phase windows" });
    const development = within(targets).getByText("Development").parentElement!;
    expect(development).toHaveTextContent("—");
  });

  it("shows no expected time or trajectory, because the planner returns none", () => {
    draw({});
    const table = screen.getByRole("region", { name: "Every step" });
    for (const absent of [/expected/i, /trajectory/i, /ahead of/i, /behind/i])
      expect(within(table).queryByText(absent)).toBeNull();
  });

  it("says the plan is kept with the roast, in the operator's words", () => {
    draw({});
    expect(
      screen.getByText(/This plan is preserved with the roast/),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/immutable|snapshot/i);
  });

  it("carries the operator's own change beside the planner's", () => {
    draw(
      {
        basis: { kind: "COPIED_FROM_USER_CHOICE", sourceRoastId: "roast-12" },
        sameLotPlanBasis: copiedFrom("12"),
      },
      "Maillard target −15 s",
    );
    expect(document.querySelector("[data-intentional-change]")).toHaveTextContent(
      "Maillard target −15 s",
    );
  });
});

describe("the intentional change step", () => {
  const changeScreen = (over: Partial<ResolvePlanResponse>) =>
    render(
      <IntentionalChange
        resolution={response(over)}
        experiment={null}
        onExperimentChange={() => undefined}
        baselineOptions={[]}
        suggestedChange={null}
      />,
    );

  it("names the roast everything else stays based on", () => {
    changeScreen({
      basis: { kind: "COPIED_FROM_USER_CHOICE", sourceRoastId: "roast-12" },
      sameLotPlanBasis: copiedFrom("12"),
    });
    expect(screen.getByText("Roast 12")).toBeInTheDocument();
    expect(
      screen.getByText(/Everything not named as a change stays as this roast ran it/),
    ).toBeInTheDocument();
  });

  it("reports the planner's change rather than offering to edit it", () => {
    changeScreen({
      basis: {
        kind: "COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE",
        sourceRoastId: "roast-12",
      },
      sameLotPlanBasis: copiedFrom("12"),
      appliedChange: { kind: "MAILLARD_DELTA_S", value: -15 },
    });
    expect(screen.getByText("Maillard -15 s")).toBeInTheDocument();
    expect(screen.getByText(/already in the numbers below/)).toBeInTheDocument();
  });

  it("keeps the test off by default", () => {
    changeScreen({ sameLotPlanBasis: copiedFrom("12") });
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByText(/Off by default/)).toBeInTheDocument();
  });
});
