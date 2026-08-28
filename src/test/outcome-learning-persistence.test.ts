import { beforeEach, describe, expect, it } from "vitest";

import { emptyTechnicalAssessment } from "../entities/roast/technical-assessment";
import { newCupValues } from "../features/cupping/lib/sca-score";
import {
  db,
  empiricalStore,
  resetDb,
  restRecordCupping,
  roastOutcomeStore,
  setRoastExecution,
} from "./db";

describe("optional outcome-learning persistence", () => {
  beforeEach(resetDb);

  it("roundtrips null versus empty observations without sharing mutable state", () => {
    const roastId = db.roasts[0]!.id;
    const assessment = {
      ...emptyTechnicalAssessment(),
      assessmentState: "COMPLETE" as const,
      observedDefects: [],
      mechanicalValidity: {
        ...emptyTechnicalAssessment().mechanicalValidity,
        missingRequiredEvents: [],
      },
    };
    const saved = roastOutcomeStore.replace(roastId, {
      technical: assessment,
      descriptive: null,
      preference: null,
    });
    expect(roastOutcomeStore.byRoastId(roastId)).toEqual(saved);
    expect(roastOutcomeStore.byRoastId(roastId)?.technical?.observedDefects).toEqual([]);
    expect(roastOutcomeStore.byRoastId(roastId)?.descriptive).toBeNull();

    (saved.technical!.observedDefects as unknown[]).push({ type: "OTHER" });
    expect(roastOutcomeStore.byRoastId(roastId)?.technical?.observedDefects).toEqual([]);
  });

  it("updates technical and descriptive outcomes independently", () => {
    const roastId = db.roasts[0]!.id;
    const preference = {
      preference: "LIKED" as const,
      targetFit: "POOR_FIT" as const,
      worksForBlack: true,
      worksForMilk: false,
      approvedForRepeat: false,
      preferredReference: false,
      notes: "Liked, but not the intended milk profile.",
    };
    roastOutcomeStore.replace(roastId, {
      technical: null,
      descriptive: null,
      preference,
    });

    setRoastExecution({ roastId, execution: "STALLED" });
    expect(roastOutcomeStore.byRoastId(roastId)?.preference).toEqual(preference);
    const technical = roastOutcomeStore.byRoastId(roastId)?.technical;

    restRecordCupping(roastId, {
      score: newCupValues(),
      primaryOutcome: "SWEET_AND_CLEAR",
      tastingNotes: ["floral"],
    });

    // The optional learning snapshot is untouched by a tasting: technical is
    // still the assessment, and preference is still what was recorded — a
    // cupping that carried no approval states nothing about either.
    const outcome = roastOutcomeStore.byRoastId(roastId);
    expect(outcome?.technical).toEqual(technical);
    expect(outcome?.preference).toEqual(preference);

    // What it tasted of lands in the durable record the review reads, which is
    // now the one place a descriptive result is written.
    expect(
      empiricalStore.reviewFor(roastId).outcome?.descriptive?.structuredOutcomes,
    ).toEqual(["SWEET_AND_CLEAR"]);
  });
});
