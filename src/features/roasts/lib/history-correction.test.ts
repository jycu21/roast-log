import { describe, expect, it } from "vitest";

import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { emptyTechnicalAssessment } from "../../../entities/roast/technical-assessment";
import { correctFromHistory, type CandidateRoast } from "./history-correction";

/** 845 g/L is HIGH density; 11.4% is HIGH moisture. */
const target = { densityGramsPerLitre: 845, moisturePct: 11.4 };

const candidate = (over: Partial<CandidateRoast> & { lotId: string }): CandidateRoast => ({
  roastId: `roast-${over.lotId}`,
  batch: over.lotId,
  densityGramsPerLitre: 845,
  moisturePct: 11.4,
  reasons: ["NEAREST_DENSITY"],
  isReference: true,
  cuppingVerdict: "APPROVED",
  finalChargeBias: "STANDARD",
  finalEarlyEnergyBias: "STANDARD",
  ...over,
});

const correct = (relevant: CandidateRoast[], green = { chargeBias: "STRONGER" as const, earlyEnergyBias: "STRONGER" as const }) =>
  correctFromHistory({ target, green, relevant, heuristic: GENERIC_V1 });

describe("two separate permissions, and both are required", () => {
  it("lets a moisture-shortlisted lot vote on charge when its density band matches", () => {
    // Example B2. Rwanda enters on NEAREST_MOISTURE and votes on charge,
    // because eligibility asks about its DENSITY and that is comparable.
    const out = correct([
      candidate({ lotId: "eth", densityGramsPerLitre: 858, moisturePct: 11.9, reasons: ["NEAREST_DENSITY"] }),
      candidate({ lotId: "rwa", densityGramsPerLitre: 825, moisturePct: 11.5, reasons: ["NEAREST_MOISTURE"] }),
    ]);
    expect(out.chargeVotes.map((v) => v.lotId)).toEqual(["eth", "rwa"]);
    expect(out.chargeBias).toBe("STANDARD");
  });

  it("REFUSES a process-shortlisted lot even when its band happens to match", () => {
    // The backdoor the same-band rule could accidentally reopen. Process would
    // not decide the bias directly — it would decide who is IN THE ELECTORATE,
    // which comes to the same thing. Kenya's density is identical to the
    // target's here, so eligible() alone returns true.
    const out = correct([
      candidate({ lotId: "eth", densityGramsPerLitre: 858, reasons: ["NEAREST_DENSITY"] }),
      candidate({ lotId: "kenya", densityGramsPerLitre: 845, reasons: ["SAME_BASE_PROCESS"] }),
    ]);
    expect(GENERIC_V1.votingPolicy.charge.eligible(845, 845)).toBe(true); // band alone says yes
    expect(out.chargeVotes.map((v) => v.lotId)).toEqual(["eth"]); // and it still does not vote
    expect(out.corrected).toEqual([]);
    expect(out.displayed.find((d) => d.lotId === "kenya")!.chargeVoteBlockedBecause)
      .toMatch(/no measured basis/i);
  });

  it("REFUSES a trait-shortlisted lot on the same reasoning", () => {
    const out = correct([
      candidate({ lotId: "eth", densityGramsPerLitre: 858, reasons: ["NEAREST_DENSITY"] }),
      candidate({ lotId: "col", densityGramsPerLitre: 845, reasons: ["SHARED_PROCESSING_TRAITS"] }),
    ]);
    expect(out.chargeVotes).toHaveLength(1);
  });

  it("REFUSES a physically shortlisted lot whose band does not match", () => {
    // The other half. Guatemala is nearest by moisture and a band away on
    // density, so it speaks to early energy and not to charge.
    const out = correct([
      candidate({ lotId: "gua", densityGramsPerLitre: 806, moisturePct: 11.2, reasons: ["NEAREST_MOISTURE"] }),
    ]);
    expect(out.chargeVotes).toEqual([]);
    expect(out.earlyEnergyVotes.map((v) => v.lotId)).toEqual(["gua"]);
    expect(out.displayed[0]!.chargeVoteBlockedBecause).toMatch(/density band/i);
  });

  it("still shows every entry, with all its reasons intact", () => {
    const out = correct([
      candidate({ lotId: "kenya", reasons: ["SAME_BASE_PROCESS", "SHARED_PROCESSING_TRAITS"] }),
    ]);
    expect(out.displayed).toHaveLength(1);
    expect(out.displayed[0]!.reasons).toEqual(["SAME_BASE_PROCESS", "SHARED_PROCESSING_TRAITS"]);
  });

  it("does not silently let a technically concerning representative vote", () => {
    const technicalAssessment = {
      ...emptyTechnicalAssessment(),
      assessmentState: "PARTIAL" as const,
      observedDefects: [{ type: "SCORCHING" as const, observed: true, note: null }],
    };
    const out = correct([
      candidate({ lotId: "eth", technicalAssessment }),
      candidate({ lotId: "rwa", densityGramsPerLitre: 825 }),
    ]);
    expect(out.chargeVotes.map((vote) => vote.lotId)).toEqual(["rwa"]);
    expect(out.displayed.find((entry) => entry.lotId === "eth")?.chargeVoteBlockedBecause)
      .toMatch(/technical eligibility needs review/i);
  });
});

describe("one lot, one vote, and the representative is chosen first", () => {
  it("requires two distinct lots, not two roasts of one coffee", () => {
    const out = correct([
      candidate({ lotId: "l1", batch: "A", densityGramsPerLitre: 858 }),
      candidate({ lotId: "l1", batch: "B", densityGramsPerLitre: 858, isReference: false }),
    ]);
    expect(out.chargeVotes).toHaveLength(1);
    expect(out.corrected).toEqual([]);
  });

  it("prefers the reference roast as the lot's representative", () => {
    const out = correct([
      candidate({ lotId: "l1", batch: "A", isReference: true, finalChargeBias: "STANDARD" }),
      candidate({ lotId: "l1", batch: "B", isReference: false, finalChargeBias: "GENTLER" }),
      candidate({ lotId: "l2", batch: "C", densityGramsPerLitre: 858, isReference: true }),
    ]);
    expect(out.chargeVotes.find((v) => v.lotId === "l1")!.batch).toBe("A");
  });

  it("does NOT fall through to another roast when the representative has no stored bias", () => {
    // Otherwise "the reference wins" quietly stops being true exactly when its
    // data is inconvenient — and the lot's vote comes from a roast the roaster
    // never nominated.
    const out = correct([
      candidate({ lotId: "l1", batch: "A", isReference: true, finalChargeBias: null }),
      candidate({ lotId: "l1", batch: "B", isReference: false, finalChargeBias: "STANDARD" }),
      candidate({ lotId: "l2", batch: "C", densityGramsPerLitre: 858 }),
    ]);
    expect(out.chargeVotes.map((v) => v.lotId)).toEqual(["l2"]);
    expect(out.displayed.find((d) => d.lotId === "l1")!.chargeVoteBlockedBecause)
      .toMatch(/no recorded/i);
  });

  it("abstains for a lot with several approved roasts and no reference", () => {
    const out = correct([
      candidate({ lotId: "l1", batch: "A", isReference: false }),
      candidate({ lotId: "l1", batch: "B", isReference: false }),
      candidate({ lotId: "l2", batch: "C", densityGramsPerLitre: 858 }),
    ]);
    expect(out.chargeVotes.map((v) => v.lotId)).toEqual(["l2"]);
  });

  it("ignores unjudged and rejected roasts", () => {
    const out = correct([
      candidate({ lotId: "l1", cuppingVerdict: "NOT_YET_CUPPED" }),
      candidate({ lotId: "l2", densityGramsPerLitre: 858, cuppingVerdict: "REJECTED" }),
    ]);
    expect(out.chargeVotes).toEqual([]);
  });
});

describe("what a vote reads, and what it records", () => {
  it("reads the stored bias, never the temperature the roast charged at", () => {
    const out = correct([
      candidate({ lotId: "l1", densityGramsPerLitre: 858, finalChargeBias: "GENTLER", chargeTempC: 213 }),
      candidate({ lotId: "l2", densityGramsPerLitre: 825, finalChargeBias: "GENTLER", chargeTempC: 213 }),
    ]);
    expect(out.chargeBias).toBe("GENTLER");
  });

  it("records why each vote was eligible for that axis", () => {
    const out = correct([
      candidate({ lotId: "rwa", batch: "17", densityGramsPerLitre: 825, moisturePct: 11.5, reasons: ["NEAREST_MOISTURE"] }),
    ]);
    expect(out.chargeVotes[0]).toMatchObject({
      lotId: "rwa",
      axis: "charge",
      bias: "STANDARD",
      shortlistReasons: ["NEAREST_MOISTURE"],
      eligibility: {
        measurement: "densityGramsPerLitre",
        candidateValue: 825,
        targetValue: 845,
        band: "HIGH",
        heuristicId: "generic-v1",
        heuristicVersion: GENERIC_V1.version,
      },
    });
  });
});

describe("agreement, per axis, over its own eligible set", () => {
  it("adopts when two eligible lots agree and differ from the rule", () => {
    const out = correct([
      candidate({ lotId: "eth", densityGramsPerLitre: 858 }),
      candidate({ lotId: "rwa", densityGramsPerLitre: 825 }),
    ]);
    expect(out.chargeBias).toBe("STANDARD");
    expect(out.corrected).toContain("charge");
  });

  it("keeps the green choice when the two charge-eligible lots disagree", () => {
    // Asserted on CHARGE alone. These lots also share a moisture band, so
    // early energy is a separate question with its own answer — which is the
    // independence this whole split exists for.
    const out = correct([
      candidate({ lotId: "eth", densityGramsPerLitre: 858, finalChargeBias: "STANDARD" }),
      candidate({ lotId: "rwa", densityGramsPerLitre: 825, finalChargeBias: "STRONGER" }),
    ]);
    expect(out.chargeBias).toBe("STRONGER");
    expect(out.corrected).not.toContain("charge");
    expect(out.reason).toMatch(/disagree/i);
  });

  it("does nothing when the eligible lots merely agree with the rule", () => {
    // Two lots, unanimous, and saying exactly what the green rule already said.
    // Agreement is not a correction — there is nothing to correct.
    const out = correct([
      candidate({ lotId: "eth", densityGramsPerLitre: 858, finalChargeBias: "STRONGER", finalEarlyEnergyBias: "STRONGER" }),
      candidate({ lotId: "rwa", densityGramsPerLitre: 825, finalChargeBias: "STRONGER", finalEarlyEnergyBias: "STRONGER" }),
    ]);
    expect(out.chargeVotes).toHaveLength(2);
    expect(out.earlyEnergyVotes).toHaveLength(2);
    expect(out.corrected).toEqual([]);
  });

  it("can correct one axis while the other disagrees", () => {
    const out = correct([
      candidate({ lotId: "eth", densityGramsPerLitre: 858, finalChargeBias: "STANDARD", finalEarlyEnergyBias: "STANDARD" }),
      candidate({ lotId: "rwa", densityGramsPerLitre: 825, finalChargeBias: "STANDARD", finalEarlyEnergyBias: "GENTLER" }),
    ]);
    expect(out.corrected).toEqual(["charge"]);
    expect(out.chargeBias).toBe("STANDARD");
    expect(out.earlyEnergyBias).toBe("STRONGER");
  });

  it("corrects the axes independently, over different eligible sets", () => {
    // Example B: one voice per axis, so neither corrects.
    const out = correct([
      candidate({ lotId: "col", densityGramsPerLitre: 876, moisturePct: 10.2, reasons: ["NEAREST_DENSITY"] }),
      candidate({ lotId: "gua", densityGramsPerLitre: 806, moisturePct: 11.2, reasons: ["NEAREST_MOISTURE"] }),
    ]);
    expect(out.chargeVotes).toHaveLength(1);
    expect(out.earlyEnergyVotes).toHaveLength(1);
    expect(out.corrected).toEqual([]);
    expect(out.chargeBias).toBe("STRONGER");
    expect(out.earlyEnergyBias).toBe("STRONGER");
  });
});

describe("a history decision becomes historical the moment it is saved", () => {
  /**
   * The record is not a cache that can be rebuilt. Rerunning the correction on
   * read would make an old plan describe a decision nobody ever made — using
   * today's green measurements, today's reference, and today's rule.
   */
  const madeToday = () =>
    correct([
      candidate({
        lotId: "rwa", batch: "08", roastId: "roast-08",
        densityGramsPerLitre: 825, moisturePct: 11.5, reasons: ["NEAREST_MOISTURE"],
      }),
      candidate({
        lotId: "eth", batch: "14", roastId: "roast-14",
        densityGramsPerLitre: 858, moisturePct: 11.9, reasons: ["NEAREST_DENSITY"],
      }),
    ]);

  it("holds everything needed to explain itself without recomputing", () => {
    const vote = madeToday().chargeVotes.find((v) => v.lotId === "rwa")!;
    expect(vote).toMatchObject({
      batch: "08",
      roastId: "roast-08",
      bias: "STANDARD",
      eligibility: {
        measurement: "densityGramsPerLitre",
        candidateValue: 825,
        targetValue: 845,
        band: "HIGH",
        heuristicVersion: GENERIC_V1.version,
      },
    });
  });

  it("is unaffected by the lot's measurements being corrected afterwards", () => {
    const saved = structuredClone(madeToday());

    // Tomorrow the density is re-measured at 830. Deliberately still HIGH —
    // 815 would fall to MID and change eligibility too, which would test two
    // things at once and prove neither. Only the cited NUMBER moves here.
    const later = correctFromHistory({
      target,
      green: { chargeBias: "STRONGER", earlyEnergyBias: "STRONGER" },
      relevant: [
        candidate({ lotId: "rwa", batch: "08", densityGramsPerLitre: 830, moisturePct: 11.5, reasons: ["NEAREST_MOISTURE"] }),
        candidate({ lotId: "eth", batch: "14", densityGramsPerLitre: 858, moisturePct: 11.9, reasons: ["NEAREST_DENSITY"] }),
      ],
      heuristic: GENERIC_V1,
    });

    expect(saved.chargeVotes.find((v) => v.lotId === "rwa")!.eligibility.candidateValue).toBe(825);
    expect(later.chargeVotes.find((v) => v.lotId === "rwa")!.eligibility.candidateValue).toBe(830);
  });

  it("is unaffected by the lot's reference moving afterwards", () => {
    const saved = structuredClone(madeToday());

    const later = correctFromHistory({
      target,
      green: { chargeBias: "STRONGER", earlyEnergyBias: "STRONGER" },
      relevant: [
        candidate({ lotId: "rwa", batch: "08", roastId: "roast-08", isReference: false, densityGramsPerLitre: 825, moisturePct: 11.5, reasons: ["NEAREST_MOISTURE"] }),
        candidate({ lotId: "rwa", batch: "12", roastId: "roast-12", isReference: true, densityGramsPerLitre: 825, moisturePct: 11.5, reasons: ["NEAREST_MOISTURE"] }),
        candidate({ lotId: "eth", batch: "14", densityGramsPerLitre: 858, moisturePct: 11.9, reasons: ["NEAREST_DENSITY"] }),
      ],
      heuristic: GENERIC_V1,
    });

    expect(saved.chargeVotes.find((v) => v.lotId === "rwa")!.batch).toBe("08");
    expect(later.chargeVotes.find((v) => v.lotId === "rwa")!.batch).toBe("12");
  });

  it("keeps the heuristic version that judged it, after the policy moves on", () => {
    const saved = structuredClone(madeToday());
    const later = correctFromHistory({
      target,
      green: { chargeBias: "STRONGER", earlyEnergyBias: "STRONGER" },
      relevant: [
        candidate({ lotId: "rwa", densityGramsPerLitre: 825, moisturePct: 11.5, reasons: ["NEAREST_MOISTURE"] }),
        candidate({ lotId: "eth", densityGramsPerLitre: 858, moisturePct: 11.9, reasons: ["NEAREST_DENSITY"] }),
      ],
      heuristic: { ...GENERIC_V1, version: "1.1.0" },
    });

    expect(saved.chargeVotes[0]!.eligibility.heuristicVersion).toBe(GENERIC_V1.version);
    expect(later.chargeVotes[0]!.eligibility.heuristicVersion).toBe("1.1.0");
  });
});
