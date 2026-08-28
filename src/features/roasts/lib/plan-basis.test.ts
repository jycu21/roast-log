import { describe, expect, it } from "vitest";
import { isStartingGuess, planBasis } from "./plan-basis";
import type { ResolvePlanResponse } from "../../../shared/api/contracts";

const response = (over: Partial<ResolvePlanResponse>): ResolvePlanResponse =>
  ({
    status: "RESOLVED",
    machineBatchProfileId: "Kaleido M10:800",
    profileRevision: 1,
    cupGoal: "OMNI",
    basis: { kind: "GREEN_RULE_ONLY", chosenByUser: false },
    sameLotPlanBasis: null,
    planningUnavailableBecause: null,
    resolvedPlan: null,
    ...over,
  }) as ResolvePlanResponse;

const copiedFrom = (batch: string) => ({
  kind: "COPIED",
  sourceRoastId: "roast-x",
  sourceBatch: batch,
  sourceProfileRevision: 1,
  sourceCupGoal: "OMNI",
});

describe("naming the basis", () => {
  it("calls a fresh coffee a new coffee", () => {
    expect(planBasis(response({}))).toMatchObject({
      kind: "NEW_COFFEE",
      headline: "New coffee",
      detail: "Starting plan from this batch profile",
    });
  });

  it("calls a reference copy production, and names the roast", () => {
    const basis = planBasis(
      response({
        basis: { kind: "COPIED_FROM_REFERENCE", sourceRoastId: "roast-12" },
        sameLotPlanBasis: copiedFrom("12") as never,
      }),
    );
    expect(basis).toMatchObject({
      kind: "PRODUCTION",
      headline: "Production",
      detail: "Repeating reference Roast 12",
    });
  });

  it("calls an accepted change development", () => {
    expect(
      planBasis(
        response({
          basis: {
            kind: "COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE",
            sourceRoastId: "roast-14",
          },
          sameLotPlanBasis: copiedFrom("14") as never,
        }),
      ),
    ).toMatchObject({
      kind: "DEVELOPMENT",
      detail: "Roast 14 + planned change",
    });
  });

  it("calls an ordinary same-lot copy same lot", () => {
    expect(
      planBasis(
        response({
          basis: { kind: "COPIED_FROM_ONLY_APPROVED", sourceRoastId: "roast-14" },
          sameLotPlanBasis: copiedFrom("14") as never,
        }),
      ),
    ).toMatchObject({ kind: "SAME_LOT", detail: "Based on Roast 14" });
  });

  it("keeps needs-choice as its own valid state", () => {
    // Not an error and not a failure — the server is asking a question, and
    // the operator has to answer it before there is a plan.
    expect(planBasis(response({ status: "NEEDS_USER_CHOICE" }))).toMatchObject({
      kind: "NEEDS_CHOICE",
      headline: "Needs choice",
    });
    expect(
      planBasis(
        response({ basis: { kind: "SEVERAL_APPROVED_CHOOSE_ONE" } }),
      ),
    ).toMatchObject({ kind: "NEEDS_CHOICE" });
  });

  it("reports unavailable with the server's own reason", () => {
    expect(
      planBasis(
        response({
          status: "PLANNING_UNAVAILABLE",
          planningUnavailableBecause: "This machine has no rule configured.",
        }),
      ),
    ).toMatchObject({
      kind: "UNAVAILABLE",
      detail: "This machine has no rule configured.",
    });
  });

  it("has nothing to say before a plan resolves", () => {
    expect(planBasis(null)).toBeNull();
  });
});

/**
 * The engine's vocabulary is how it talks to itself. An operator standing at a
 * machine gets "Based on Roast 14".
 */
describe("no internal vocabulary reaches the screen", () => {
  const every: ResolvePlanResponse[] = [
    response({}),
    response({ basis: { kind: "GREEN_RULE_WITH_HISTORY", chosenByUser: true } }),
    response({
      basis: { kind: "COPIED_FROM_REFERENCE", sourceRoastId: "r" },
      sameLotPlanBasis: copiedFrom("12") as never,
    }),
    response({ basis: { kind: "SEVERAL_APPROVED_CHOOSE_ONE" } }),
    response({ basis: { kind: "SAME_LOT_NOTHING_SUITABLE" } }),
    response({ basis: { kind: "NO_HEURISTIC_CONFIGURED" } }),
    response({ status: "NEEDS_USER_CHOICE" }),
    response({ status: "PLANNING_UNAVAILABLE" }),
  ];

  it("never prints an enum name, a gate or a branch number", () => {
    for (const candidate of every) {
      const basis = planBasis(candidate)!;
      const text = `${basis.headline} ${basis.detail}`;
      expect(text).not.toMatch(/_/);
      expect(text).not.toMatch(/GREEN_RULE|COPIED_FROM|BRANCH|Gate \d|policy/i);
    }
  });

  it("gives every basis a headline and a detail", () => {
    for (const candidate of every) {
      const basis = planBasis(candidate)!;
      expect(basis.headline.length).toBeGreaterThan(0);
      expect(basis.detail.length).toBeGreaterThan(0);
    }
  });
});

describe("the starting-guess banner", () => {
  const withSources = (charge: string, drying: string): ResolvePlanResponse =>
    response({
      resolvedPlan: {
        resolvedChargeSource: charge,
        resolvedTargets: {
          sources: {
            dryingSeconds: drying,
            maillardSeconds: "MACHINE_DEFAULT",
            developmentSeconds: "MACHINE_DEFAULT",
            deltaBtC: "MACHINE_DEFAULT",
          },
        },
      },
    } as never);

  it("shows when any headline number is still a guess", () => {
    expect(isStartingGuess(withSources("STARTING_GUESS", "MACHINE_DEFAULT"))).toBe(
      true,
    );
    expect(isStartingGuess(withSources("MACHINE_DEFAULT", "STARTING_GUESS"))).toBe(
      true,
    );
  });

  it("stays away once the profile has been calibrated", () => {
    expect(
      isStartingGuess(withSources("MACHINE_DEFAULT", "MACHINE_DEFAULT")),
    ).toBe(false);
  });

  it("claims nothing before a plan resolves", () => {
    expect(isStartingGuess(null)).toBe(false);
    expect(isStartingGuess(response({}))).toBe(false);
  });
});
