import { describe, expect, it, vi } from "vitest";

import { authoredStartingProfiles } from "../../../entities/roast/batch-profile";
import { CUP_GOAL_OFFSETS } from "../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { M10_CONFIG, type Machine } from "../../../entities/roast/machine";
import { resolvePlan } from "../../../entities/roast/resolve-plan";
import {
  resolvePlanOperation,
  type HistoricalDecisionSnapshot,
  type PlanningHeuristic,
  type PlanningLotRecord,
  type PlanningRepository,
  type PlanningRoastRecord,
} from "./resolve-plan-operation";

const profiles = authoredStartingProfiles(M10_CONFIG);
const profile = profiles.find((candidate) => candidate.nominalBatchSizeG === 800)!;
const otherProfile = profiles.find((candidate) => candidate.nominalBatchSizeG === 600)!;

const lot = (
  id: string,
  densityGramsPerLitre: number | null,
  moisturePct: number | null,
  process = "Natural",
): PlanningLotRecord => ({
  id,
  name: id,
  process,
  densityGramsPerLitre,
  moisturePct,
});

const target = lot("target", 845, 11.4, "Washed");

const decision = (
  machineBatchProfileId: string,
  finalChargeBias: HistoricalDecisionSnapshot["finalChargeBias"] = "STANDARD",
  finalEarlyEnergyBias: HistoricalDecisionSnapshot["finalEarlyEnergyBias"] = "STANDARD",
): HistoricalDecisionSnapshot => ({
  heuristicId: GENERIC_V1.id,
  heuristicVersion: GENERIC_V1.version,
  machineBatchProfileId,
  profileRevision: 0,
  cupGoal: "OMNI",
  finalChargeBias,
  finalEarlyEnergyBias,
});

const snapshot = (onProfile = profile) => ({
  decision: decision(onProfile.id),
  resolvedPlan: resolvePlan({
    machine: M10_CONFIG,
    profile: onProfile,
    chargeBias: "STANDARD",
    earlyEnergyBias: "STANDARD",
    cupGoal: CUP_GOAL_OFFSETS.OMNI,
    heuristic: GENERIC_V1,
  }),
});

const roast = (
  id: string,
  greenLotId: string,
  over: Partial<PlanningRoastRecord> = {},
): PlanningRoastRecord => ({
  id,
  batch: id,
  roastDate: "2026-08-01",
  greenLotId,
  machineBatchProfileId: profile.id,
  cuppingVerdict: "APPROVED",
  isReference: true,
  reachedDrop: true,
  corrections: [],
  advisorState: null,
  acceptedChange: null,
  planSnapshot: snapshot(),
  ...over,
});

const repository = (input: {
  lots?: PlanningLotRecord[];
  roasts?: PlanningRoastRecord[];
  machine?: Machine;
  selectedProfile?: typeof profile;
} = {}): PlanningRepository => {
  const selected = input.selectedProfile ?? profile;
  const lots = input.lots ?? [target];
  const roasts = input.roasts ?? [];
  return {
    profileById: (id) => id === selected.id ? selected : null,
    machineForProfile: () => input.machine ?? M10_CONFIG,
    lotById: (id) => lots.find((candidate) => candidate.id === id) ?? null,
    lots: () => lots,
    roasts: () => roasts,
  };
};

const run = (
  repo: PlanningRepository,
  over: Partial<Parameters<typeof resolvePlanOperation>[0]["request"]> = {},
  heuristics?: Readonly<Record<string, PlanningHeuristic>>,
) => resolvePlanOperation({
  request: {
    machineBatchProfileId: profile.id,
    greenLotId: target.id,
    cupGoal: "OMNI",
    ...over,
  },
  repository: repo,
  heuristics,
});

describe("the application-level planning operation", () => {
  it("uses the selected policy object and records the version actually invoked", () => {
    const choose = vi.fn(GENERIC_V1.choose);
    const selected = {
      ...GENERIC_V1,
      id: "pinned-policy",
      version: "0.9.7",
      choose,
    } satisfies PlanningHeuristic;
    const machine = { ...M10_CONFIG, firstRoastHeuristicId: selected.id };

    const result = run(repository({ machine }), {}, { [selected.id]: selected });

    expect(choose).toHaveBeenCalledOnce();
    expect(result.decision).toMatchObject({
      heuristicId: selected.id,
      heuristicVersion: selected.version,
    });
    expect(result.resolvedPlan).toMatchObject({
      heuristicId: selected.id,
      heuristicVersion: selected.version,
    });
  });

  it("composes shortlist, both voting gates, history correction and resolution", () => {
    const nearestDensity = lot("nearest-density", 842, 11.25);
    const nearestMoisture = lot("nearest-moisture", 835, 11.35);
    const processOnly = lot("process-only", 841, 11.3, "Washed");
    const unrelated = lot("unrelated", 830, 11.2, "Wet-hulled");
    const result = run(repository({
      lots: [target, nearestDensity, nearestMoisture, processOnly, unrelated],
      roasts: [
        roast("density-ref", nearestDensity.id),
        roast("moisture-ref", nearestMoisture.id),
        roast("process-ref", processOnly.id),
        roast("unrelated-ref", unrelated.id),
      ],
    }));

    expect(result.basis.kind).toBe("GREEN_RULE_WITH_HISTORY");
    expect(result.decision).toMatchObject({
      initialChargeBias: "STRONGER",
      initialEarlyEnergyBias: "STRONGER",
      finalChargeBias: "STANDARD",
      finalEarlyEnergyBias: "STANDARD",
    });
    expect(result.historyCorrection?.corrected).toEqual(["charge", "earlyEnergy"]);
    expect(result.historyVotes.charge.map((vote) => vote.lotId).sort())
      .toEqual([nearestDensity.id, nearestMoisture.id].sort());
    expect(result.historyVotes.earlyEnergy.map((vote) => vote.lotId).sort())
      .toEqual([nearestDensity.id, nearestMoisture.id].sort());
    expect(result.relevantLots.find((entry) => entry.lotId === processOnly.id)?.reasons)
      .toEqual(["SAME_BASE_PROCESS"]);
    expect(result.historyVotes.charge.some((vote) => vote.lotId === processOnly.id)).toBe(false);
    expect(result.relevantLots.some((entry) => entry.lotId === unrelated.id)).toBe(false);
    expect(result.historyVotes.charge[0]!.eligibility).toMatchObject({
      measurement: "densityGramsPerLitre",
      band: "HIGH",
      heuristicId: GENERIC_V1.id,
      heuristicVersion: GENERIC_V1.version,
    });
    expect(result.resolvedPlan?.resolvedCharge.value).toBe(211);
  });

  it("keeps both green biases when history does not clear both voting gates", () => {
    const nearestDensity = lot("nearest-density", 819, 10.5, "Natural");
    const nearestMoisture = lot("nearest-moisture", 818, 10.9, "Natural");
    const processOnly = lot("process-only", null, null, "Washed");
    const result = run(repository({
      lots: [target, nearestDensity, nearestMoisture, processOnly],
      roasts: [
        roast("density-ref", nearestDensity.id),
        roast("moisture-ref", nearestMoisture.id),
        roast("process-ref", processOnly.id),
      ],
    }));

    // The two physical entries are in the wrong density band, while the
    // same-process entry has no physical admission. Nobody may vote on charge.
    expect(result.historyVotes.charge).toEqual([]);
    expect(result.relevantLots.find((entry) => entry.lotId === processOnly.id)?.mayVoteOnCharge)
      .toBe(false);
    expect(result.decision).toMatchObject({
      initialChargeBias: "STRONGER",
      finalChargeBias: "STRONGER",
      initialEarlyEnergyBias: "STRONGER",
      finalEarlyEnergyBias: "STRONGER",
    });
  });

  it("does not let a reference with a missing stored bias fall through to its sibling", () => {
    const a = lot("a", 842, 11.2);
    const b = lot("b", 835, 11.35);
    const missing = {
      ...snapshot(),
      decision: decision(profile.id, null, "STANDARD"),
    };
    const result = run(repository({
      lots: [target, a, b],
      roasts: [
        roast("a-reference", a.id, { planSnapshot: missing }),
        roast("a-sibling", a.id, { isReference: false }),
        roast("b-reference", b.id),
      ],
    }));

    expect(result.historyVotes.charge.map((vote) => vote.roastId)).toEqual(["b-reference"]);
    expect(result.decision.finalChargeBias).toBe("STRONGER");
    expect(result.relevantLots.find((entry) => entry.lotId === a.id)?.chargeVoteBlockedBecause)
      .toMatch(/no recorded decision/i);
  });

  it("keeps cross-profile and null-profile same-lot history narrative-only", () => {
    const result = run(repository({
      roasts: [
        roast("other-profile", target.id, {
          machineBatchProfileId: otherProfile.id,
          planSnapshot: snapshot(otherProfile),
        }),
        roast("unknown-profile", target.id, {
          machineBatchProfileId: null,
          planSnapshot: null,
        }),
      ],
    }));

    expect(result.status).toBe("RESOLVED");
    expect(result.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(result.sameLotHistory).toHaveLength(2);
    expect(result.sameLotHistory.every((entry) => !entry.usable)).toBe(true);
  });

  it("never admits null-profile or other-profile roasts as numeric history voters", () => {
    const exact = lot("exact", 842, 11.3);
    const unknown = lot("unknown", 840, 11.35);
    const other = lot("other", 839, 11.38);
    const result = run(repository({
      lots: [target, exact, unknown, other],
      roasts: [
        roast("exact-ref", exact.id),
        roast("unknown-ref", unknown.id, { machineBatchProfileId: null }),
        roast("other-ref", other.id, {
          machineBatchProfileId: otherProfile.id,
          planSnapshot: snapshot(otherProfile),
        }),
      ],
    }));

    expect(result.relevantLots.map((entry) => entry.lotId)).toEqual([exact.id]);
    expect(result.historyVotes.charge.map((vote) => vote.roastId)).toEqual(["exact-ref"]);
    expect(result.historyVotes.earlyEnergy.map((vote) => vote.roastId)).toEqual(["exact-ref"]);
    expect(result.decision.finalChargeBias).toBe("STRONGER");
    expect(result.decision.finalEarlyEnergyBias).toBe("STRONGER");
  });

  it("copies a same-profile reference snapshot without invoking the green policy", () => {
    const choose = vi.fn(GENERIC_V1.choose);
    const selected = { ...GENERIC_V1, choose } satisfies PlanningHeuristic;
    const reference = roast("reference", target.id);
    const result = run(
      repository({ roasts: [reference] }),
      {},
      { [selected.id]: selected },
    );

    expect(choose).not.toHaveBeenCalled();
    expect(result.basis).toEqual({
      kind: "COPIED_FROM_REFERENCE",
      sourceRoastId: reference.id,
    });
    expect(result.sameLotPlanBasis).toMatchObject({
      sourceRoastId: reference.id,
      sourceProfileRevision: 0,
      sourceCupGoal: "OMNI",
    });
    expect(result.resolvedPlan).toEqual(reference.planSnapshot?.resolvedPlan);
  });

  it("returns needs-user-choice without a silent green/default fallback", () => {
    const result = run(repository({
      roasts: [roast("unjudged", target.id, {
        cuppingVerdict: "NOT_YET_CUPPED",
        isReference: false,
        planSnapshot: null,
      })],
    }));

    expect(result.status).toBe("NEEDS_USER_CHOICE");
    expect(result.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
    expect(result.resolvedPlan).toBeNull();
    expect(result.actions.map((action) => action.kind))
      .toEqual(["BUILD_ON_ROAST", "START_FRESH_FROM_PROFILE"]);
  });

  it("runs the green path only after an explicit start-fresh action", () => {
    const repo = repository({
      roasts: [roast("unjudged", target.id, {
        cuppingVerdict: "NOT_YET_CUPPED",
        isReference: false,
        planSnapshot: null,
      })],
    });

    const result = run(repo, { action: { kind: "START_FRESH_FROM_PROFILE" } });
    expect(result.status).toBe("RESOLVED");
    expect(result.basis).toEqual({ kind: "GREEN_RULE_ONLY", chosenByUser: true });
    expect(result.resolvedPlan).not.toBeNull();
  });

  it("preserves the accepted-change same-lot branch and its source citation", () => {
    const previous = roast("previous", target.id, {
      cuppingVerdict: "NOT_YET_CUPPED",
      isReference: false,
      advisorState: "ACCEPTED",
      acceptedChange: { kind: "CHARGE_DELTA_C", value: -2 },
    });

    const result = run(repository({ roasts: [previous] }));
    expect(result.status).toBe("RESOLVED");
    expect(result.basis).toEqual({
      kind: "COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE",
      sourceRoastId: previous.id,
    });
    expect(result.appliedChange).toEqual({ kind: "CHARGE_DELTA_C", value: -2 });
    expect(result.sameLotPlanBasis?.sourceRoastId).toBe(previous.id);
    expect(result.resolvedPlan).not.toBeNull();
  });

  it("returns several-approved as a choice state, then copies an explicit choice", () => {
    const a = roast("approved-a", target.id, { isReference: false });
    const b = roast("approved-b", target.id, { isReference: false });
    const repo = repository({ roasts: [a, b] });

    const waiting = run(repo);
    expect(waiting.status).toBe("NEEDS_USER_CHOICE");
    expect(waiting.basis.kind).toBe("SEVERAL_APPROVED_CHOOSE_ONE");
    expect(waiting.choices?.map((choice) => choice.roastId)).toEqual([a.id, b.id]);

    const chosen = run(repo, { action: { kind: "BUILD_ON_ROAST", roastId: b.id } });
    expect(chosen.status).toBe("RESOLVED");
    expect(chosen.basis).toEqual({ kind: "COPIED_FROM_USER_CHOICE", sourceRoastId: b.id });
  });

  it("returns planning-unavailable when the profile has no configured heuristic", () => {
    const machine = { ...M10_CONFIG, firstRoastHeuristicId: null };
    const result = run(repository({ machine }));

    expect(result.status).toBe("PLANNING_UNAVAILABLE");
    expect(result.basis.kind).toBe("NO_HEURISTIC_CONFIGURED");
    expect(result.resolvedPlan).toBeNull();
  });

  it("returns a by-value snapshot that later profile and machine edits cannot rewrite", () => {
    const mutableProfile = structuredClone(profile);
    const mutableMachine = structuredClone(M10_CONFIG);
    const result = run(repository({
      selectedProfile: mutableProfile,
      machine: mutableMachine,
    }));

    mutableProfile.charge.STRONGER.value!.value = 219;
    mutableMachine.controlChannels[0]!.label = "Changed later";

    expect(result.resolvedPlan?.resolvedCharge.value).toBe(213);
    expect(result.machineSnapshot.controlChannels[0]!.label).toBe("Heat");
  });
});
