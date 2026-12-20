import { describe, expect, it } from "vitest";

import { M10_CONFIG } from "../../../entities/roast/machine";
import { authoredStartingProfiles } from "../../../entities/roast/batch-profile";
import { CUP_GOAL_OFFSETS } from "../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { emptyTechnicalAssessment } from "../../../entities/roast/technical-assessment";
import { selectFirstRoast, type SameLotRoast } from "./first-roast-selection";

const profile = authoredStartingProfiles(M10_CONFIG).find((p) => p.nominalBatchSizeG === 800)!;

const green = (over = {}) => ({
  densityGramsPerLitre: 845,
  moisturePct: 11.4,
  baseProcess: "WASHED" as const,
  processingTraits: [],
  extra: [],
  ...over,
});

const select = (over: Partial<Parameters<typeof selectFirstRoast>[0]> = {}) =>
  selectFirstRoast({
    machine: M10_CONFIG,
    profile,
    heuristic: GENERIC_V1,
    green: green(),
    cupGoal: "OMNI",
    cupGoalOffsets: CUP_GOAL_OFFSETS.OMNI,
    sameLot: [],
    shortlist: [],
    ...over,
  });

const past = (over: Partial<SameLotRoast> & { id: string }): SameLotRoast => ({
  batch: over.id,
  machineBatchProfileId: profile.id,
  cuppingVerdict: "NOT_YET_CUPPED",
  isReference: false,
  reachedDrop: true,
  corrections: [],
  advisorState: null,
  acceptedChange: null,
  executedSequence: profile.baseSequence.map((s) => ({
    stepId: s.stepId,
    stage: s.stage,
    trigger: s.trigger,
    setpoints: s.setpoints.map((sp) => ({ channelId: sp.channelId, value: sp.value.value })),
  })),
  ...over,
});

describe("a coffee this app has never seen", () => {
  it("chooses a charge rather than handing back the profile's middle setting", () => {
    const out = select();
    expect(out.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(out.finalChargeBias).toBe("STRONGER");
    expect(out.resolved!.resolvedCharge).toEqual({ sensorId: "beadProbe", value: 213, unit: "CELSIUS" });
  });

  it("resolves the same bias to that profile's own numbers", () => {
    const at600 = authoredStartingProfiles(M10_CONFIG).find((p) => p.nominalBatchSizeG === 600)!;
    const a = select({ profile: at600 });
    const b = select();
    expect(a.finalChargeBias).toBe(b.finalChargeBias);
    expect(a.record.machineBatchProfileId).toBe(at600.id);
    expect(b.record.machineBatchProfileId).toBe(profile.id);
  });

  it("records everything needed to explain the plan years later", () => {
    expect(select().record).toMatchObject({
      heuristicId: "generic-v1",
      heuristicVersion: GENERIC_V1.version,
      machineBatchProfileId: profile.id,
      profileRevision: 0,
      initialChargeBias: "STRONGER",
      finalChargeBias: "STRONGER",
      cupGoal: "OMNI",
    });
    expect(select().record.featuresUsed).toEqual([
      { name: "densityGramsPerLitre", value: 845 },
      { name: "moisturePct", value: 11.4 },
    ]);
  });

  it("keeps the rows that contributed nothing", () => {
    const out = select({ green: green({ densityGramsPerLitre: 800 }) });
    expect(out.record.chargeRows.some((r) => r.step === 0)).toBe(true);
  });
});

describe("the same-lot branch, all five outcomes", () => {
  it("1 — copies the reference roast's EXECUTED sequence", () => {
    const executed = past({ id: "21", isReference: true, cuppingVerdict: "APPROVED" }).executedSequence;
    const out = select({ sameLot: [past({ id: "21", isReference: true, cuppingVerdict: "APPROVED" })] });
    expect(out.basis.kind).toBe("COPIED_FROM_REFERENCE");
    expect(out.resolved!.resolvedSequence).toEqual(executed);
    // The green rule did not run.
    expect(out.record.chargeRows).toEqual([]);
  });

  it("2 — copies the only approved roast when there is no reference", () => {
    const out = select({ sameLot: [past({ id: "08", cuppingVerdict: "APPROVED" })] });
    expect(out.basis.kind).toBe("COPIED_FROM_ONLY_APPROVED");
  });

  it("3 — asks which to build on when several are approved", () => {
    const out = select({
      sameLot: [
        past({ id: "04", cuppingVerdict: "APPROVED" }),
        past({ id: "08", cuppingVerdict: "APPROVED" }),
      ],
    });
    expect(out.basis.kind).toBe("SEVERAL_APPROVED_CHOOSE_ONE");
    expect(out.resolved).toBeNull();
    expect(out.choices!.map((c) => c.batch)).toEqual(["04", "08"]);
    expect(out.actions.map((a) => a.kind)).toEqual([
      "BUILD_ON_ROAST",
      "START_FRESH_FROM_PROFILE",
    ]);
  });

  it("4 — builds roast #2 from the last roast plus the one accepted change", () => {
    // Nothing cupped, nothing approved, but a change was accepted. Ordinary
    // controlled iteration, and it must not fall through to "choose something".
    const out = select({
      sameLot: [past({ id: "21", advisorState: "ACCEPTED", acceptedChange: { kind: "CHARGE_DELTA_C", value: -2 } })],
    });
    expect(out.basis.kind).toBe("COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE");
    expect(out.appliedChange).toEqual({ kind: "CHARGE_DELTA_C", value: -2 });
    expect(out.record.chargeRows).toEqual([]);
  });

  it("5 — shows the history and refuses to re-run the green rule", () => {
    const out = select({ sameLot: [past({ id: "21" })] });
    expect(out.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
    expect(out.basis.kind).not.toBe("GREEN_RULE_ONLY");
    expect(out.resolved).toBeNull();
    expect(out.history).toHaveLength(1);
  });

  it("5 — offers exactly two named actions, and takes neither by itself", () => {
    const out = select({ sameLot: [past({ id: "21" })] });
    expect(out.actions.map((a) => a.kind)).toEqual(["BUILD_ON_ROAST", "START_FRESH_FROM_PROFILE"]);
  });

  it("runs the green rule only once the roaster explicitly starts fresh", () => {
    const out = select({
      sameLot: [past({ id: "21" })],
      explicitAction: { kind: "START_FRESH_FROM_PROFILE" },
    });
    expect(out.basis).toMatchObject({ kind: "GREEN_RULE_ONLY", chosenByUser: true });
  });

  it("never promotes an unjudged roast to reference on the roaster's behalf", () => {
    const out = select({ sameLot: [past({ id: "21" })] });
    expect(out.history.every((h) => !h.isReference)).toBe(true);
  });
});

describe("what may be built on", () => {
  it("refuses a roast whose corrections were never recorded", () => {
    // null is "nobody recorded whether it ran clean" — not "it ran clean".
    const out = select({ sameLot: [past({ id: "21", cuppingVerdict: "APPROVED", corrections: null })] });
    expect(out.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
    expect(out.history[0]!.unusableBecause).toMatch(/were not recorded/i);
  });

  it("refuses a roast carrying an OTHER correction", () => {
    const out = select({
      sameLot: [past({ id: "21", cuppingVerdict: "APPROVED", corrections: [{ kind: "OTHER", note: "opened the drum" }] })],
    });
    expect(out.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
    expect(out.history[0]!.unusableBecause).toMatch(/cannot be applied automatically/i);
  });

  it("refuses a roast that never reached drop", () => {
    const out = select({ sameLot: [past({ id: "21", cuppingVerdict: "APPROVED", reachedDrop: false })] });
    expect(out.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
  });

  it("treats [] as a positive fact and builds on it happily", () => {
    const out = select({ sameLot: [past({ id: "21", cuppingVerdict: "APPROVED", isReference: true, corrections: [] })] });
    expect(out.basis.kind).toBe("COPIED_FROM_REFERENCE");
  });

  it("surfaces technical concern without inventing a new same-lot disqualification", () => {
    const technicalAssessment = {
      ...emptyTechnicalAssessment(),
      assessmentState: "PARTIAL" as const,
      observedDefects: [{ type: "TIPPING" as const, observed: true, note: null }],
    };
    const out = select({
      sameLot: [past({
        id: "21",
        cuppingVerdict: "APPROVED",
        isReference: true,
        technicalAssessment,
      })],
    });
    expect(out.basis.kind).toBe("COPIED_FROM_REFERENCE");
    expect(out.history[0]?.technicalEligibility.status).toBe("NEEDS_REVIEW");
  });

  it("shows a reference from ANOTHER profile without copying it", () => {
    // Its numbers are 600 g numbers. Visible is not copyable.
    const out = select({
      sameLot: [past({ id: "10", isReference: true, cuppingVerdict: "APPROVED", machineBatchProfileId: "Kaleido M10:600" })],
    });
    expect(out.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(out.history).toHaveLength(1);
    expect(out.history[0]!.unusableBecause).toMatch(/different batch profile/i);
  });
});

describe("a machine that cannot plan", () => {
  it("generates nothing, and says so", () => {
    const out = select({ machine: { ...M10_CONFIG, name: "Unplanned", firstRoastHeuristicId: null }, profile: null });
    expect(out.basis.kind).toBe("NO_HEURISTIC_CONFIGURED");
    expect(out.resolved).toBeNull();
  });
});
