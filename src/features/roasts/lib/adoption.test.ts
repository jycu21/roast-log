import { describe, expect, it } from "vitest";

import { adoptionOffers, MACHINE_DEFAULT_THRESHOLD, type Reading } from "./adoption";
import { emptyTechnicalAssessment } from "../../../entities/roast/technical-assessment";

const evidence = (over: Partial<Parameters<typeof adoptionOffers>[0]> = {}) =>
  adoptionOffers({
    measurement: "DRY_END_TEMP_C",
    sameLot: [],
    sameProfile: [],
    ...over,
  });

const reading = (id: string, greenLotId: string, value: number) => ({
  roastId: id,
  batch: id,
  greenLotId,
  value,
});

describe("two actions, two bars", () => {
  it("offers same-lot adoption from a single roast", () => {
    // Same-lot evidence can NEVER have two unique coffees — it is one coffee by
    // definition — so requiring two would block adoption exactly where the
    // evidence is strongest.
    const out = evidence({ sameLot: [reading("08", "kenya", 166)] });
    expect(out.useForThisPlan.available).toBe(true);
    expect(out.useForThisPlan.value).toBe(166);
  });

  it("adopts ONE named roast's reading, never a summary of several", () => {
    const out = evidence({
      sameLot: [reading("04", "kenya", 166), reading("08", "kenya", 168), reading("10", "kenya", 167)],
    });
    // Not the median of 166/167/168. A value nobody roasted is not evidence —
    // and 167 is the median here, so asserting only "not 167" would be luck.
    expect(out.useForThisPlan.options.map((o) => o.value)).toEqual([166, 168, 167]);
    expect(out.useForThisPlan).not.toHaveProperty("median");
    // The offered value IS one of the readings, and specifically the first.
    expect(out.useForThisPlan.value).toBe(166);
    expect(out.useForThisPlan.options.map((o) => o.value)).toContain(out.useForThisPlan.value);
  });

  it("shows the whole sample so the roaster can see what they are choosing from", () => {
    const out = evidence({
      sameLot: [reading("04", "kenya", 166), reading("08", "kenya", 168)],
    });
    expect(out.useForThisPlan.summary).toMatch(/166.*168|two roasts/i);
  });

  it("surfaces technical review without inventing a same-lot exclusion rule", () => {
    const assessed = {
      ...emptyTechnicalAssessment(),
      assessmentState: "PARTIAL" as const,
      observedDefects: [{ type: "TIPPING" as const, observed: true, note: null }],
    };
    const out = evidence({
      sameLot: [{ ...reading("08", "kenya", 166), technicalAssessment: assessed }],
    });
    expect(out.useForThisPlan.available).toBe(true);
    expect(out.useForThisPlan.technicalReviews[0]).toMatchObject({
      roastId: "08",
      status: "NEEDS_REVIEW",
    });
  });

  it("promotes nothing to a machine default, whatever the same-lot sample", () => {
    const out = evidence({
      sameLot: Array.from({ length: 9 }, (_, i) => reading(`r${i}`, "kenya", 166 + i)),
    });
    expect(out.reviewForMachineDefault.available).toBe(false);
    expect(out.reviewForMachineDefault.reason).toMatch(/multiple coffees|one coffee/i);
  });
});

describe("the machine-default bar is about the PROFILE, not one coffee", () => {
  const across = (roasts: number, coffees: number): Reading[] =>
    Array.from({ length: roasts }, (_, i) => reading(`r${i}`, `lot-${i % coffees}`, 166));

  it("stays shut below the threshold", () => {
    expect(evidence({ sameProfile: across(5, 3) }).reviewForMachineDefault.available).toBe(false);
  });

  it("stays shut when the roasts are all one coffee", () => {
    // Six roasts of one Sumatra say something about that Sumatra.
    expect(evidence({ sameProfile: across(8, 1) }).reviewForMachineDefault.available).toBe(false);
  });

  it("opens once both halves are met", () => {
    const out = evidence({ sameProfile: across(MACHINE_DEFAULT_THRESHOLD.roasts, MACHINE_DEFAULT_THRESHOLD.distinctLots) });
    expect(out.reviewForMachineDefault.available).toBe(true);
  });

  it("WRITES NOTHING when the threshold is crossed", () => {
    // Crossing it makes a button appear. Approval is a person, every time.
    const out = evidence({ sameProfile: across(12, 5) });
    expect(out.reviewForMachineDefault.available).toBe(true);
    expect(out.reviewForMachineDefault).not.toHaveProperty("applied");
    expect(out.reviewForMachineDefault.requiresApproval).toBe(true);
  });

  it("hands the review everything the approval record has to store", () => {
    const out = evidence({ sameProfile: across(8, 3) });
    expect(out.reviewForMachineDefault.evidenceReviewed).toMatchObject({
      measurement: "DRY_END_TEMP_C",
      n: 8,
      distinctLots: 3,
    });
    expect(out.reviewForMachineDefault.evidenceReviewed!.values).toHaveLength(8);
  });

  it("does not silently count a technically defective roast as calibration evidence", () => {
    const assessed = {
      ...emptyTechnicalAssessment(),
      assessmentState: "COMPLETE" as const,
      observedDefects: [{ type: "SCORCHING" as const, observed: true, note: null }],
    };
    const sample = across(6, 2);
    sample[0] = { ...sample[0]!, technicalAssessment: assessed };
    const out = evidence({ sameProfile: sample });
    expect(out.reviewForMachineDefault.available).toBe(false);
    expect(out.reviewForMachineDefault.technicalExclusions[0]).toMatchObject({
      roastId: "r0",
      status: "NEEDS_REVIEW",
    });
  });

  it.each(["DEMO_FIXTURE", "GENERATED_EXAMPLE", "UNVERIFIED_HISTORICAL"] as const)(
    "does not count %s as calibration evidence",
    (sourceClassification) => {
      const sample = across(6, 2);
      sample[0] = { ...sample[0]!, sourceClassification };
      const out = evidence({ sameProfile: sample });
      expect(out.reviewForMachineDefault.available).toBe(false);
      expect(out.reviewForMachineDefault.technicalExclusions[0]).toMatchObject({
        roastId: "r0",
        status: "EXCLUDED",
      });
    },
  );
});
