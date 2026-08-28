import { describe, expect, it } from "vitest";

import { weightLossEvidence } from "./weight-loss-evidence";
import { emptyTechnicalAssessment } from "../../../entities/roast/technical-assessment";

const roast = (id: string, greenInGrams: number, roastedOutGrams: number) => ({
  id,
  greenLotId: `lot-${id}`,
  machineBatchProfileId: "Kaleido M10:600",
  cupGoal: "OMNI" as const,
  greenInGrams,
  roastedOutGrams,
  turningPointSeconds: null, turningPointTempC: null,
  dryEndSeconds: null, dryEndTempC: null,
  firstCrackSeconds: null, firstCrackTempC: null,
  dropSeconds: null, dropTempC: null,
});

const target = { id: "t", machineBatchProfileId: "Kaleido M10:600", cupGoal: "OMNI" };

describe("weight loss carries evidence and no verdict", () => {
  it("summarises what this profile's own roasts actually did", () => {
    const out = weightLossEvidence(target, [
      roast("a", 600, 528), // 12.0
      roast("b", 600, 525), // 12.5
      roast("c", 600, 522), // 13.0
    ]);
    expect(out.n).toBe(3);
    expect(out.median).toBeCloseTo(12.5, 5);
  });

  it("NEVER returns a tone, band or verdict", () => {
    // An earlier draft invented five weight-loss bands inside a plan about not
    // inventing numbers. Weight loss is an outcome of the whole roast, not a
    // target anyone set, and colouring it would imply a judgement nobody made.
    const out = weightLossEvidence(target, [roast("a", 600, 528)]);
    expect(out).not.toHaveProperty("tone");
    expect(out).not.toHaveProperty("band");
    expect(out).not.toHaveProperty("verdict");
    expect(out).not.toHaveProperty("flag");
  });

  it("says plainly when there is nothing to compare against", () => {
    const out = weightLossEvidence(target, []);
    expect(out.n).toBe(0);
    expect(out.median).toBeNull();
    expect(out.summary).toMatch(/no comparable roasts/i);
  });

  it("counts distinct coffees, because ten roasts of one Sumatra is one coffee", () => {
    const out = weightLossEvidence(target, [
      { ...roast("a", 600, 528), greenLotId: "same" },
      { ...roast("b", 600, 525), greenLotId: "same" },
    ]);
    expect(out.n).toBe(2);
    expect(out.uniqueCoffeeCount).toBe(1);
  });

  it("stays inside the profile boundary", () => {
    const out = weightLossEvidence(target, [
      roast("a", 600, 528),
      { ...roast("b", 1000, 870), machineBatchProfileId: "Kaleido M10:1000" },
    ]);
    expect(out.n).toBe(1);
  });

  it("mentions moisture as the thing that moves it, without acting on it", () => {
    // Wetter green loses more mass at the same roast degree, which is why Rao
    // reads weight loss beside a colour measurement rather than alone.
    const out = weightLossEvidence(target, [roast("a", 600, 528)]);
    expect(out.caveat).toMatch(/moisture/i);
    expect(out.caveat).toMatch(/colour|color/i);
  });

  it("reports technical concerns without hiding the measured outcome", () => {
    const assessed = {
      ...emptyTechnicalAssessment(),
      assessmentState: "PARTIAL" as const,
      observedDefects: [{ type: "SCORCHING" as const, observed: true, note: null }],
    };
    const out = weightLossEvidence(target, [
      { ...roast("a", 600, 528), technicalAssessment: assessed },
    ]);
    expect(out.values).toEqual([12]);
    expect(out.technicalReviews[0]).toMatchObject({ roastId: "a", status: "NEEDS_REVIEW" });
  });
});
