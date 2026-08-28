import { describe, expect, it } from "vitest";
import {
  describeEvidence,
  exactProfileAndGoal,
  sameProfile,
  getObservedEvidence,
  suggestedRange,
  type EvidenceRoast,
} from "./observed-evidence";
import { emptyTechnicalAssessment } from "../../../entities/roast/technical-assessment";

const target = {
  id: "target",
  greenLotId: "lot-a",
  machineBatchProfileId: "m10-600",
  cupGoal: "OMNI" as const,
};

const roast = (over: Partial<EvidenceRoast> & { id: string }): EvidenceRoast => ({
  greenLotId: "lot-a",
  machineBatchProfileId: "m10-600",
  cupGoal: "OMNI",
  value: 6,
  primaryOutcome: null,
  approved: false,
  ...over,
});

const evidence = (candidates: EvidenceRoast[]) =>
  getObservedEvidence({ target, candidates });

describe("candidate selection", () => {
  it("pools only the same batch size", () => {
    const result = evidence([
      roast({ id: "a", approved: true, value: 6 }),
      roast({ id: "b", approved: true, value: 9, machineBatchProfileId: "m10-1000" }),
    ]);
    // 1000 g is a different measurement on the same drum, not a wider spread.
    expect(result.approved.values).toEqual([6]);
  });

  it("pools only the same cup goal", () => {
    const result = evidence([
      roast({ id: "a", approved: true, value: 6 }),
      roast({ id: "b", approved: true, value: 8, cupGoal: "MILK" }),
    ]);
    expect(result.approved.values).toEqual([6]);
  });

  it("never counts the target as its own evidence", () => {
    expect(
      evidence([roast({ id: "target", approved: true })]).approved.n,
    ).toBe(0);
  });

  it("ignores roasts with nothing measured", () => {
    expect(
      evidence([roast({ id: "a", approved: true, value: null })]).approved.n,
    ).toBe(0);
  });

  it("is a swappable policy the statistics do not inspect", () => {
    const everything = () => true;
    const result = getObservedEvidence({
      target,
      candidates: [roast({ id: "a", approved: true, value: 9, cupGoal: "MILK" })],
      matchingPolicy: everything,
    });
    expect(result.approved.values).toEqual([9]);
    // The default policy would have excluded it.
    expect(exactProfileAndGoal(target, roast({ id: "a", cupGoal: "MILK" }))).toBe(
      false,
    );
  });

  it("keeps descriptive measurement history visible and reports technical review", () => {
    const result = evidence([roast({
      id: "a",
      approved: true,
      technicalAssessment: {
        ...emptyTechnicalAssessment(),
        assessmentState: "PARTIAL",
        observedDefects: [{ type: "SCORCHING", observed: true, note: null }],
      },
    })]);
    expect(result.approved.values).toEqual([6]);
    expect(result.technicalReviews[0]).toMatchObject({
      roastId: "a",
      status: "NEEDS_REVIEW",
    });
  });
});

describe("classification", () => {
  it("splits rejections by what the advisor's own rule does", () => {
    const result = evidence([
      roast({ id: "a", approved: true, value: 6 }),
      // Underdeveloped → R-03 "push development 20 s longer".
      roast({ id: "b", primaryOutcome: "UNDERDEVELOPED", value: 4.5 }),
      // Roasty → R-08 "drop 2°C earlier".
      roast({ id: "c", primaryOutcome: "ROASTY", value: 8 }),
    ]);
    expect(result.approved.values).toEqual([6]);
    expect(result.rejectedUnder.values).toEqual([4.5]);
    expect(result.rejectedOver.values).toEqual([8]);
  });

  it("treats thin body as under and bitter finish as over", () => {
    const result = evidence([
      roast({ id: "a", primaryOutcome: "THIN_BODY", value: 4 }),
      roast({ id: "b", primaryOutcome: "BITTER_FINISH", value: 8 }),
    ]);
    expect(result.rejectedUnder.values).toEqual([4]);
    expect(result.rejectedOver.values).toEqual([8]);
  });

  it("excludes outcomes our rules fix at the charge or Maillard end", () => {
    const result = evidence([
      roast({ id: "a", primaryOutcome: "BAKED", value: 5 }),
      roast({ id: "b", primaryOutcome: "HARSH_ACIDITY", value: 7 }),
      roast({ id: "c", primaryOutcome: "FLAT", value: 6 }),
    ]);
    // Not neutral data points — absent entirely, and counted so the total
    // still reconciles with what the log shows.
    expect(result.rejectedUnder.n).toBe(0);
    expect(result.rejectedOver.n).toBe(0);
    expect(result.excludedCount).toBe(3);
  });
});

describe("statistics", () => {
  const approvedValues = (values: number[], lots?: string[]) =>
    evidence(
      values.map((value, index) =>
        roast({
          id: `r${index}`,
          approved: true,
          value,
          greenLotId: lots?.[index] ?? `lot-${index}`,
        }),
      ),
    ).approved;

  it("returns values ascending, whatever order they arrived in", () => {
    expect(approvedValues([7, 5, 6]).values).toEqual([5, 6, 7]);
  });

  it("computes median and quartiles by linear interpolation", () => {
    const group = approvedValues([5, 6, 7, 8]);
    expect(group.median).toBe(6.5);
    expect(group.q1).toBeCloseTo(5.75, 5);
    expect(group.q3).toBeCloseTo(7.25, 5);
  });

  it("counts distinct coffees, not roasts", () => {
    // Ten attempts at one Sumatra is one coffee's worth of evidence.
    const group = approvedValues([6, 6, 6], ["lot-x", "lot-x", "lot-x"]);
    expect(group.n).toBe(3);
    expect(group.uniqueCoffeeCount).toBe(1);
  });

  it("survives a single reading without pretending to a distribution", () => {
    const group = approvedValues([6]);
    expect(group).toMatchObject({ n: 1, median: 6, q1: 6, q3: 6 });
  });

  it("is empty, not null-ish, when there is nothing", () => {
    expect(evidence([]).approved).toMatchObject({ n: 0, median: null });
  });
});

describe("suggested range", () => {
  const build = (count: number, coffees: number) =>
    evidence(
      Array.from({ length: count }, (_, index) =>
        roast({
          id: `r${index}`,
          approved: true,
          value: 5 + index * 0.2,
          greenLotId: `lot-${index % coffees}`,
        }),
      ),
    );

  it("withholds a suggestion until there are enough roasts", () => {
    expect(suggestedRange(build(5, 3))).toBeNull();
    expect(suggestedRange(build(6, 3))).not.toBeNull();
  });

  it("withholds a suggestion drawn from a single coffee", () => {
    // Six roasts of one lot says how that lot behaves, not the cup goal.
    expect(suggestedRange(build(6, 1))).toBeNull();
  });

  it("suggests the middle 50%, not the full range", () => {
    const range = suggestedRange(build(8, 4));
    // Values run 5.0 to 6.4; the outer quarters are excluded so one odd roast
    // cannot widen the suggestion permanently.
    expect(range!.low).toBeGreaterThan(5);
    expect(range!.high).toBeLessThan(6.4);
  });

  it("never derives a suggestion from rejections alone", () => {
    const rejectedOnly = evidence(
      Array.from({ length: 8 }, (_, index) =>
        roast({
          id: `r${index}`,
          primaryOutcome: "UNDERDEVELOPED",
          value: 4 + index * 0.1,
          greenLotId: `lot-${index}`,
        }),
      ),
    );
    expect(suggestedRange(rejectedOnly)).toBeNull();
  });
});

describe("describeEvidence", () => {
  it("states the counts rather than grading confidence", () => {
    const one = evidence([roast({ id: "a", approved: true })]).approved;
    expect(describeEvidence(one)).toBe("1 roast · 1 coffee");

    const several = evidence([
      roast({ id: "a", approved: true, greenLotId: "lot-a" }),
      roast({ id: "b", approved: true, greenLotId: "lot-b" }),
    ]).approved;
    expect(describeEvidence(several)).toBe("2 roasts · 2 coffees");
  });

  it("says so plainly when there is nothing", () => {
    expect(describeEvidence(evidence([]).approved)).toBe(
      "no comparable roasts yet",
    );
  });
});

describe("a profile that was never recorded is not a group", () => {
  const roast = (id: string, profile: string | null, value: number) => ({
    id,
    greenLotId: `lot-${id}`,
    machineBatchProfileId: profile,
    cupGoal: "OMNI" as const,
    value,
    primaryOutcome: null,
    approved: true,
  });

  it("does not pool two roasts whose profile is unknown", () => {
    // null means "nobody recorded it" — one may be a Probat at 5 kg and the
    // other an M10 at 500 g. Matching them to each other would build an
    // evidence pool out of the one fact that says they are incomparable.
    const evidence = getObservedEvidence({
      target: { id: "t", greenLotId: "", machineBatchProfileId: null, cupGoal: "OMNI" },
      candidates: [roast("a", null, 5), roast("b", null, 7)],
    });
    expect(evidence.approved.n).toBe(0);
  });

  it("keeps an unrecorded roast out of a real profile's pool", () => {
    const evidence = getObservedEvidence({
      target: { id: "t", greenLotId: "", machineBatchProfileId: "m10-600", cupGoal: "OMNI" },
      candidates: [roast("a", "m10-600", 5), roast("b", null, 99)],
    });
    expect(evidence.approved.values).toEqual([5]);
  });

  it("keeps two machines apart at the same nominal batch size", () => {
    const evidence = getObservedEvidence({
      target: { id: "t", greenLotId: "", machineBatchProfileId: "Kaleido M10:600", cupGoal: "OMNI" },
      candidates: [roast("a", "Kaleido M10:600", 5), roast("b", "Probat P12:600", 99)],
    });
    expect(evidence.approved.values).toEqual([5]);
  });
});

describe("the profile boundary, as one invariant", () => {
  // Eight measurements are coming, each with its own selection policy. Every
  // one goes through sameProfile rather than writing its own comparison —
  // eight hand-written checks is eight chances to forget one of these cases.
  const t = (id: string | null) => ({ machineBatchProfileId: id });
  const c = (id: string | null) => ({ machineBatchProfileId: id });

  it("matches only an identical, recorded profile", () => {
    expect(sameProfile(t("m10-600"), c("m10-600"))).toBe(true);
  });

  it("never matches when the TARGET was not recorded", () => {
    expect(sameProfile(t(null), c("m10-600"))).toBe(false);
  });

  it("never matches when the CANDIDATE was not recorded", () => {
    expect(sameProfile(t("m10-600"), c(null))).toBe(false);
  });

  it("never matches null to null", () => {
    expect(sameProfile(t(null), c(null))).toBe(false);
  });

  it("does not match the same nominal weight on another machine", () => {
    expect(sameProfile(t("Kaleido M10:600"), c("Probat P12:600"))).toBe(false);
  });

  it("does not match another batch size on the same machine", () => {
    expect(sameProfile(t("Kaleido M10:600"), c("Kaleido M10:1000"))).toBe(false);
  });

  it("matches two roasts that weighed differently but share a profile", () => {
    // 598 g and 601 g are what the scale said. The profile is what the roaster
    // chose, and it is the same one, so these are comparable.
    expect(sameProfile(t("Kaleido M10:600"), c("Kaleido M10:600"))).toBe(true);
  });

  it("is the only thing the goal policy uses to decide the boundary", () => {
    // Identical goal, identical everything else, profiles differ -> excluded.
    const base = { id: "b", greenLotId: "l", cupGoal: "OMNI" as const, value: 5, primaryOutcome: null, approved: true };
    const target = { id: "t", greenLotId: "", machineBatchProfileId: "m10-600", cupGoal: "OMNI" as const };
    expect(exactProfileAndGoal(target, { ...base, machineBatchProfileId: "m10-600" })).toBe(true);
    expect(exactProfileAndGoal(target, { ...base, machineBatchProfileId: "m10-700" })).toBe(false);
  });
});
