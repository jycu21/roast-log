import { describe, expect, it } from "vitest";

import { authoredStartingProfiles } from "../../../entities/roast/batch-profile";
import { CUP_GOAL_OFFSETS } from "../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { M10_CONFIG } from "../../../entities/roast/machine";
import { resolvePlan } from "../../../entities/roast/resolve-plan";
import { emptyTechnicalAssessment } from "../../../entities/roast/technical-assessment";
import {
  InvalidPlanningActionError,
  resolvePlanOperation,
  startingPointsOperation,
  type PlanningLotRecord,
  type PlanningRepository,
  type PlanningRoastRecord,
} from "./resolve-plan-operation";
import { ResolvePlanResponseSchema } from "../../../shared/api/contracts";
import { sameProcessLabel, startingPointCandidates } from "./starting-points";

/**
 * THE MANUAL STARTING GUESS.
 *
 * The scenario throughout is the one the feature was built for: a brand new Red
 * Honey the log has never seen, beside a shelf of Honeys the operator has
 * roasted for years. The tests below exist to prove that the software lets a
 * person say "start from that one" and never once says it itself.
 */

const profile800 = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 800,
)!;
const profile600 = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 600,
)!;
const machine = { ...M10_CONFIG, id: "machine-m10", active: true };

const redHoney: PlanningLotRecord = {
  id: "lot-red-honey",
  name: "Costa Rica Sonora",
  process: "Red Honey",
  densityGramsPerLitre: 812,
  moisturePct: 10.7,
};

const worka: PlanningLotRecord = {
  id: "lot-worka",
  name: "Ethiopia Worka",
  process: "Honey",
  densityGramsPerLitre: 818,
  moisturePct: 10.5,
};

const kiambu: PlanningLotRecord = {
  id: "lot-kiambu",
  name: "Kenya Kiambu",
  process: "Washed",
  densityGramsPerLitre: 705,
  moisturePct: 11.2,
};

/** A stored plan snapshot exactly as a real accepted plan would carry one. */
const storedPlan = (profile: typeof profile800) => {
  const resolved = resolvePlan({
    machine,
    profile,
    chargeBias: "STANDARD",
    earlyEnergyBias: "STANDARD",
    cupGoal: CUP_GOAL_OFFSETS.OMNI,
    heuristic: GENERIC_V1,
  });
  return {
    decision: {
      heuristicId: GENERIC_V1.id,
      heuristicVersion: GENERIC_V1.version,
      machineBatchProfileId: profile.id,
      profileRevision: profile.revision,
      cupGoal: "OMNI",
      finalChargeBias: "STANDARD" as const,
      finalEarlyEnergyBias: "STANDARD" as const,
    },
    resolvedPlan: resolved,
  };
};

const roast = (over: Partial<PlanningRoastRecord> = {}): PlanningRoastRecord => ({
  id: "roast-14",
  batch: "014",
  roastDate: "2026-06-01",
  greenLotId: worka.id,
  machineBatchProfileId: profile800.id,
  cuppingVerdict: "APPROVED",
  isReference: true,
  reachedDrop: true,
  corrections: [],
  advisorState: null,
  acceptedChange: null,
  planSnapshot: storedPlan(profile800),
  sourceClassification: "REAL_ARTIFACT",
  ...over,
});

const repositoryOf = (
  lots: readonly PlanningLotRecord[],
  roasts: readonly PlanningRoastRecord[],
  profiles = [profile800, profile600],
): PlanningRepository => ({
  profileById: (id) => profiles.find((p) => p.id === id) ?? null,
  machineForProfile: () => machine,
  lotById: (id) => lots.find((lot) => lot.id === id) ?? null,
  lots: () => lots,
  roasts: () => roasts,
});

const resolve = (
  repository: PlanningRepository,
  action?: Parameters<typeof resolvePlanOperation>[0]["request"]["action"],
) =>
  resolvePlanOperation({
    request: {
      machineBatchProfileId: profile800.id,
      greenLotId: redHoney.id,
      cupGoal: "OMNI",
      ...(action ? { action } : {}),
    },
    repository,
  });

describe("the app never infers that two processes are related", () => {
  it("treats Red Honey and Honey as two different labels", () => {
    expect(sameProcessLabel("Red Honey", "Honey")).toBe(false);
    expect(sameProcessLabel("Honey", "Black Honey")).toBe(false);
    expect(sameProcessLabel("Anaerobic Honey", "Honey")).toBe(false);
  });

  it("treats one label typed two ways as the same label", () => {
    expect(sameProcessLabel("  red honey ", "Red Honey")).toBe(true);
  });

  it("says a process is unroasted only when no lot carries that exact label", () => {
    const known = startingPointsOperation({
      request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
      repository: repositoryOf([redHoney, worka], [roast()]),
    });
    expect(known.history).toMatchObject({
      processLabel: "Red Honey",
      processRoastedBefore: false,
      lotRoastedBefore: false,
    });
  });

  it("does not claim a process is new when it was roasted on another profile", () => {
    const otherProfile = { ...redHoney, id: "lot-red-honey-2", name: "Another Red Honey" };
    const found = startingPointsOperation({
      request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
      repository: repositoryOf(
        [redHoney, otherProfile],
        [roast({ id: "roast-9", greenLotId: otherProfile.id, machineBatchProfileId: profile600.id })],
      ),
    });
    expect(found.history.processRoastedBefore).toBe(true);
    expect(found.history.processRoastedOnThisProfile).toBe(false);
  });

  it("never ranks a candidate up for its process label, even an identical one", () => {
    // One candidate carries the SAME EXACT label and is far by density; the
    // other is a Washed coffee 1 g/L away. The label is reported as a fact and
    // is not allowed to move a row, so the nearer coffee still leads.
    const anotherRedHoney: PlanningLotRecord = {
      id: "lot-red-honey-b",
      name: "Another Red Honey",
      process: "Red Honey",
      densityGramsPerLitre: 640,
      moisturePct: 10.7,
    };
    const nearWashed: PlanningLotRecord = {
      ...kiambu,
      densityGramsPerLitre: 813,
      moisturePct: 10.7,
    };

    const listed = startingPointsOperation({
      request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
      repository: repositoryOf([redHoney, anotherRedHoney, nearWashed], [
        roast({ id: "r-same-label", batch: "002", greenLotId: anotherRedHoney.id, isReference: false, cuppingVerdict: "NOT_YET_CUPPED" }),
        roast({ id: "r-near", batch: "001", greenLotId: nearWashed.id, isReference: false, cuppingVerdict: "NOT_YET_CUPPED" }),
      ]),
    });

    expect(listed.candidates.map((c) => c.roastId)).toEqual([
      "r-near",
      "r-same-label",
    ]);
    // Reported, not ranked on.
    expect(
      listed.candidates.find((c) => c.roastId === "r-same-label")!.facts,
    ).toContainEqual({ kind: "SAME_EXACT_PROCESS" });
  });

  it("builds no candidate for a lot the repository cannot resolve", () => {
    expect(
      startingPointCandidates({
        target: redHoney,
        planningProfileId: profile800.id,
        roasts: [],
        lotById: () => null,
      }),
    ).toEqual([]);
  });
});

describe("choosing a previous roast as a starting guess", () => {
  it("leaves the automatic cold start exactly as it was when starting fresh", () => {
    const repository = repositoryOf([redHoney, worka], [roast()]);
    const automatic = resolve(repository);
    const fresh = resolve(repository, { kind: "START_FRESH_FROM_PROFILE" });

    expect(automatic.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(fresh.resolvedPlan).toEqual(automatic.resolvedPlan);
    expect(fresh.startingPoint?.chosen).toBeNull();
    // The offer is available; it is not in force.
    expect(automatic.startingPoint?.offerable).toBe(true);
  });

  it("records the basis as a manual starting guess, with its facts snapshotted", () => {
    const result = resolve(repositoryOf([redHoney, worka], [roast()]), {
      kind: "USE_STARTING_POINT",
      roastId: "roast-14",
    });

    expect(result.status).toBe("RESOLVED");
    expect(result.basis).toEqual({
      kind: "MANUAL_STARTING_POINT",
      sourceRoastId: "roast-14",
    });
    expect(result.startingPoint?.chosen).toMatchObject({
      sourceRoastId: "roast-14",
      sourceBatch: "014",
      sourceLotId: worka.id,
      sourceLotName: "Ethiopia Worka",
      sourceProcess: "Honey",
      sourceMachineBatchProfileId: profile800.id,
      sourceClassification: "REAL_ARTIFACT",
      chosenManually: true,
    });
    // Nobody assessed the source roast's corrections, so the borrowed sequence
    // is the PLANNED one and says so rather than claiming to be executed.
    expect(result.startingPoint?.chosen?.borrowedSequenceBasis).toBe("PLANNED");
  });

  it("borrows the sequence but never the source coffee's own facts", () => {
    const repository = repositoryOf([redHoney, worka], [roast()]);
    const automatic = resolve(repository);
    const borrowed = resolve(repository, {
      kind: "USE_STARTING_POINT",
      roastId: "roast-14",
    });

    const source = storedPlan(profile800).resolvedPlan;
    expect(borrowed.resolvedPlan!.resolvedSequence).toEqual(source.resolvedSequence);

    // The current coffee still owns its own targets, profile and machine. The
    // phase windows come from THIS profile and THIS cup goal, not the source's.
    expect(borrowed.resolvedPlan!.resolvedTargets).toEqual(
      automatic.resolvedPlan!.resolvedTargets,
    );
    expect(borrowed.profileRevision).toBe(profile800.revision);
    expect(borrowed.machineBatchProfileId).toBe(profile800.id);
    expect(borrowed.cupGoal).toBe("OMNI");

    // And this coffee's measurements are still this coffee's.
    expect(borrowed.decision.machineBatchProfileId).toBe(profile800.id);
    expect(borrowed.sameLotPlanBasis).toBeNull();
  });

  it("keeps the manual basis out of the green rule's history vote", () => {
    // No bias was decided, so nothing about this plan can vote on a later one.
    const borrowed = resolve(repositoryOf([redHoney, worka], [roast()]), {
      kind: "USE_STARTING_POINT",
      roastId: "roast-14",
    });
    expect(borrowed.decision.finalChargeBias).toBeNull();
    expect(borrowed.decision.finalEarlyEnergyBias).toBeNull();
    expect(borrowed.decision.chargeRows).toEqual([]);
    expect(borrowed.decision.earlyEnergyRows).toEqual([]);
  });
});

describe("the profile boundary has no manual exception", () => {
  it("refuses a roast from a different batch profile, however deliberate", () => {
    const repository = repositoryOf(
      [redHoney, worka],
      [roast({ machineBatchProfileId: profile600.id, planSnapshot: storedPlan(profile600) })],
    );
    expect(() =>
      resolve(repository, { kind: "USE_STARTING_POINT", roastId: "roast-14" }),
    ).toThrow(InvalidPlanningActionError);
  });

  it("shows the other-profile roast as context, with no way to select it", () => {
    const listed = startingPointsOperation({
      request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
      repository: repositoryOf(
        [redHoney, worka],
        [roast({ machineBatchProfileId: profile600.id, planSnapshot: storedPlan(profile600) })],
      ),
    });
    expect(listed.candidates).toHaveLength(1);
    expect(listed.candidates[0]).toMatchObject({
      selectable: false,
      notSelectableBecause: "Different batch profile · context only.",
    });
  });
});

describe("what may not become a numeric starting point", () => {
  it.each(["DEMO_FIXTURE", "GENERATED_EXAMPLE", "UNVERIFIED_HISTORICAL"] as const)(
    "refuses a %s record",
    (sourceClassification) => {
      const repository = repositoryOf(
        [redHoney, worka],
        [roast({ sourceClassification })],
      );
      expect(() =>
        resolve(repository, { kind: "USE_STARTING_POINT", roastId: "roast-14" }),
      ).toThrow(InvalidPlanningActionError);

      const listed = startingPointsOperation({
        request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
        repository,
      });
      expect(listed.candidates[0]!.selectable).toBe(false);
    },
  );

  it("treats a record with no stated classification as unverified", () => {
    const { sourceClassification: _omitted, ...unstated } = roast();
    expect(() =>
      resolve(repositoryOf([redHoney, worka], [unstated]), {
        kind: "USE_STARTING_POINT",
        roastId: "roast-14",
      }),
    ).toThrow(InvalidPlanningActionError);
  });

  it("refuses a roast whose execution is not reconstructable", () => {
    const repository = repositoryOf(
      [redHoney, worka],
      [roast({
        technicalAssessment: {
          ...emptyTechnicalAssessment(),
          assessmentState: "COMPLETE",
          mechanicalValidity: {
            state: "NOT_RECONSTRUCTABLE",
            reachedDrop: true,
            corrections: "RECORDED",
            missingRequiredEvents: [],
            reasons: ["The control sequence was never recorded."],
          },
        },
      })],
    );
    expect(() =>
      resolve(repository, { kind: "USE_STARTING_POINT", roastId: "roast-14" }),
    ).toThrow(InvalidPlanningActionError);
  });

  it("refuses a roast that never reached drop", () => {
    expect(() =>
      resolve(repositoryOf([redHoney, worka], [roast({ reachedDrop: false })]), {
        kind: "USE_STARTING_POINT",
        roastId: "roast-14",
      }),
    ).toThrow(InvalidPlanningActionError);
  });

  it("refuses a roast that does not exist", () => {
    expect(() =>
      resolve(repositoryOf([redHoney, worka], [roast()]), {
        kind: "USE_STARTING_POINT",
        roastId: "roast-nope",
      }),
    ).toThrow(InvalidPlanningActionError);
  });

  it("sends a same-lot roast down the same-lot branch instead of borrowing it", () => {
    expect(() =>
      resolve(
        repositoryOf([redHoney], [roast({ greenLotId: redHoney.id })]),
        { kind: "USE_STARTING_POINT", roastId: "roast-14" },
      ),
    ).toThrow(InvalidPlanningActionError);
  });

  it("calls an executed sequence executed only once corrections were assessed", () => {
    const listed = startingPointsOperation({
      request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
      repository: repositoryOf(
        [redHoney, worka],
        [roast({
          technicalAssessment: {
            ...emptyTechnicalAssessment(),
            assessmentState: "PARTIAL",
            mechanicalValidity: {
              state: "RECONSTRUCTABLE",
              reachedDrop: true,
              corrections: "CONFIRMED_NONE",
              missingRequiredEvents: [],
              reasons: [],
            },
          },
        })],
      ),
    });
    expect(listed.candidates[0]).toMatchObject({
      selectable: true,
      sequenceBasis: "EXECUTED",
    });
  });
});

describe("the candidate list is ordered by stateable facts, never a score", () => {
  it("puts reference before approved, then nearest density, then recency", () => {
    const lots = [redHoney, worka, kiambu, { ...kiambu, id: "lot-far", name: "Far Coffee", densityGramsPerLitre: 600 }];
    const listed = startingPointsOperation({
      request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
      repository: repositoryOf(lots, [
        roast({ id: "r-far", batch: "003", greenLotId: "lot-far", isReference: false, cuppingVerdict: "APPROVED" }),
        roast({ id: "r-near", batch: "002", greenLotId: kiambu.id, isReference: false, cuppingVerdict: "APPROVED" }),
        roast({ id: "r-ref", batch: "001", greenLotId: worka.id, isReference: true }),
      ]),
    });
    expect(listed.candidates.map((c) => c.roastId)).toEqual([
      "r-ref",
      "r-near",
      "r-far",
    ]);
  });

  it("abstains rather than scoring zero when a measurement is missing", () => {
    const unmeasured = {
      ...kiambu,
      id: "lot-unmeasured",
      name: "Unmeasured",
      densityGramsPerLitre: null,
      moisturePct: null,
    };
    const listed = startingPointsOperation({
      request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
      repository: repositoryOf([redHoney, unmeasured, worka], [
        roast({ id: "r-unmeasured", batch: "002", greenLotId: unmeasured.id, isReference: false, cuppingVerdict: "NOT_YET_CUPPED" }),
        roast({ id: "r-measured", batch: "001", greenLotId: worka.id, isReference: false, cuppingVerdict: "NOT_YET_CUPPED" }),
      ]),
    });

    // The unmeasured coffee sorts LAST on the density axis rather than winning
    // it with a distance of zero.
    expect(listed.candidates.map((c) => c.roastId)).toEqual([
      "r-measured",
      "r-unmeasured",
    ]);
    expect(
      listed.candidates.find((c) => c.roastId === "r-unmeasured")!.facts,
    ).not.toContainEqual(expect.objectContaining({ kind: "DENSITY_DIFFERENCE" }));
  });

  it("states differences as quantities and never as a similarity", () => {
    const listed = startingPointsOperation({
      request: { machineBatchProfileId: profile800.id, greenLotId: redHoney.id },
      repository: repositoryOf([redHoney, worka], [roast()]),
    });
    expect(listed.candidates[0]!.facts).toEqual([
      { kind: "REFERENCE_ROAST" },
      { kind: "APPROVED" },
      { kind: "DENSITY_DIFFERENCE", deltaGramsPerLitre: 6 },
      { kind: "MOISTURE_DIFFERENCE", deltaPct: -0.2 },
    ]);
    // No SAME_EXACT_PROCESS: "Honey" is not "Red Honey", and nothing here
    // invents a weaker relationship to put in its place.
    expect(listed.candidates[0]!.facts).not.toContainEqual({
      kind: "SAME_EXACT_PROCESS",
    });
    expect(listed.candidates[0]!.process).toBe("Honey");
  });
});

describe("changing the choice before the plan is accepted", () => {
  it("keeps only the final choice, with no trace of the earlier one", () => {
    const other: PlanningLotRecord = { ...worka, id: "lot-other", name: "Other Honey" };
    const repository = repositoryOf([redHoney, worka, other], [
      roast(),
      roast({ id: "roast-20", batch: "020", greenLotId: other.id, isReference: false }),
    ]);

    const first = resolve(repository, { kind: "USE_STARTING_POINT", roastId: "roast-14" });
    const second = resolve(repository, { kind: "USE_STARTING_POINT", roastId: "roast-20" });
    const removed = resolve(repository, { kind: "START_FRESH_FROM_PROFILE" });

    expect(first.startingPoint!.chosen!.sourceRoastId).toBe("roast-14");
    expect(second.startingPoint!.chosen!.sourceRoastId).toBe("roast-20");
    expect(JSON.stringify(second)).not.toContain("roast-14");

    expect(removed.startingPoint!.chosen).toBeNull();
    expect(removed.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(JSON.stringify(removed.resolvedPlan)).not.toContain("roast-14");
  });
});

describe("a borrowed basis is never dressed up as same-lot evidence", () => {
  it("leaves sameLotPlanBasis empty, so nothing reads it as this lot's history", () => {
    const borrowed = resolve(repositoryOf([redHoney, worka], [roast()]), {
      kind: "USE_STARTING_POINT",
      roastId: "roast-14",
    });
    // `sameLotPlanBasis` is what the UI turns into "Copied from Roast 14" and
    // "Based on Roast 14" — both same-lot claims. A borrowed roast is not this
    // lot's history and must never populate it, whatever its basis kind.
    expect(borrowed.sameLotPlanBasis).toBeNull();
    expect(borrowed.basis).toMatchObject({ kind: "MANUAL_STARTING_POINT" });
  });

  it("runs no shortlist and casts no cross-lot vote", () => {
    const borrowed = resolve(repositoryOf([redHoney, worka, kiambu], [
      roast(),
      roast({ id: "roast-15", batch: "015", greenLotId: kiambu.id, isReference: false }),
    ]), { kind: "USE_STARTING_POINT", roastId: "roast-14" });

    // The shortlist is the one place base-process classification lives. It must
    // not run for a borrowed plan, or a process family would reach the numbers
    // through the back door.
    expect(borrowed.relevantLots).toEqual([]);
    expect(borrowed.historyCorrection).toBeNull();
    expect(borrowed.historyVotes).toEqual({ charge: [], earlyEnergy: [] });
  });
});

describe("the current coffee keeps its own intent", () => {
  it("uses THIS plan's cup goal, not the source roast's", () => {
    // The source roast was planned for MILK; this one is being planned for
    // CLARITY. The borrowed sequence comes across; the goal does not.
    const milkSource = roast({
      planSnapshot: {
        ...storedPlan(profile800),
        decision: { ...storedPlan(profile800).decision, cupGoal: "MILK" },
      },
    });
    const repository = repositoryOf([redHoney, worka], [milkSource]);

    const borrowed = resolvePlanOperation({
      request: {
        machineBatchProfileId: profile800.id,
        greenLotId: redHoney.id,
        cupGoal: "CLARITY",
        action: { kind: "USE_STARTING_POINT", roastId: "roast-14" },
      },
      repository,
    });
    const clarityFresh = resolvePlanOperation({
      request: {
        machineBatchProfileId: profile800.id,
        greenLotId: redHoney.id,
        cupGoal: "CLARITY",
      },
      repository,
    });

    expect(borrowed.cupGoal).toBe("CLARITY");
    expect(borrowed.resolvedPlan!.resolvedTargets)
      .toEqual(clarityFresh.resolvedPlan!.resolvedTargets);
    // The source's own goal is recorded as a fact about the SOURCE, and is not
    // this plan's goal.
    expect(borrowed.startingPoint!.chosen!.sourceCupGoal).toBe("MILK");
    expect(borrowed.decision.cupGoal).toBe("CLARITY");
  });

  it("inherits neither the source coffee's approval nor its reference standing", () => {
    const borrowed = resolve(repositoryOf([redHoney, worka], [roast()]), {
      kind: "USE_STARTING_POINT",
      roastId: "roast-14",
    });
    // The source is an approved reference. Nothing about this plan says this
    // coffee is approved or has a reference.
    expect(borrowed.sameLotHistory).toEqual([]);
    expect(borrowed.appliedChange).toBeNull();
    expect(borrowed.choices).toBeNull();
  });
});

describe("a stored plan that disagrees with its own roast row", () => {
  it("is refused rather than borrowed", () => {
    // The roast row claims 800 g; the plan it actually ran was resolved at
    // 600 g. Trusting the row would put 600 g numbers on an 800 g plan.
    const lying = roast({
      machineBatchProfileId: profile800.id,
      planSnapshot: storedPlan(profile600),
    });
    expect(() =>
      resolve(repositoryOf([redHoney, worka], [lying]), {
        kind: "USE_STARTING_POINT",
        roastId: "roast-14",
      }),
    ).toThrow(InvalidPlanningActionError);
  });
});

describe("plans accepted before this feature existed", () => {
  it("still parse, and read as having no borrowed basis", () => {
    const before = resolve(repositoryOf([redHoney, worka], [roast()]));
    const { startingPoint: _absent, ...withoutField } = before;

    // The exact shape a plan_snapshot_json row written last month holds.
    const reparsed = ResolvePlanResponseSchema.parse(
      JSON.parse(JSON.stringify(withoutField)),
    );
    expect(reparsed.startingPoint).toBeNull();
    expect(reparsed.resolvedPlan).toEqual(before.resolvedPlan);
  });
});

describe("real same-lot history supersedes a borrowed guess", () => {
  const sameLotReference = roast({
    id: "roast-red-1",
    batch: "R01",
    greenLotId: redHoney.id,
    isReference: true,
    cuppingVerdict: "APPROVED",
  });

  it("uses this coffee's own reference through the ordinary branch", () => {
    const next = resolve(
      repositoryOf([redHoney, worka], [roast(), sameLotReference]),
    );
    expect(next.basis).toEqual({
      kind: "COPIED_FROM_REFERENCE",
      sourceRoastId: "roast-red-1",
    });
    expect(next.startingPoint?.offerable).toBe(false);
    expect(next.startingPoint?.chosen).toBeNull();
  });

  it("refuses to keep borrowing once that reference exists", () => {
    expect(() =>
      resolve(repositoryOf([redHoney, worka], [roast(), sameLotReference]), {
        kind: "USE_STARTING_POINT",
        roastId: "roast-14",
      }),
    ).toThrow(/no longer usable as a starting point/);
  });
});
