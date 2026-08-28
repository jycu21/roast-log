import { describe, expect, it } from "vitest";

import { technicalEligibilityFor } from "./evidence-eligibility";
import {
  emptyTechnicalAssessment,
  type TechnicalRoastAssessment,
} from "./technical-assessment";
import {
  withDescriptiveSensory,
  withPreferenceAssessment,
  withTechnicalAssessment,
  type DescriptiveSensoryResult,
  type RoastOutcomeSnapshot,
} from "./sensory-outcome";

const sound = (): TechnicalRoastAssessment => ({
  ...emptyTechnicalAssessment(),
  assessmentState: "COMPLETE",
  mechanicalValidity: {
    state: "RECONSTRUCTABLE",
    reachedDrop: true,
    corrections: "CONFIRMED_NONE",
    missingRequiredEvents: [],
    reasons: [],
  },
  roastExecutionValidity: { state: "NO_CONCERN_RECORDED", reasons: [] },
  observedDefects: [],
  assessedAt: "2026-08-27T00:00:00.000Z",
});

const descriptive: DescriptiveSensoryResult = {
  structuredOutcomes: ["SWEET_AND_CLEAR"],
  flavourDescriptors: ["Bergamot", "Floral"],
  acidity: 8.5,
  sweetness: 8,
  bitterness: 1,
  body: 6,
  clarity: 9,
  roastiness: 1,
  aftertaste: 8,
  notes: "Bright and floral.",
};

describe("three independent outcome-learning axes", () => {
  it("a technical failure does not overwrite the descriptive cup result", () => {
    const initial: RoastOutcomeSnapshot<TechnicalRoastAssessment> = {
      technical: sound(),
      descriptive,
      preference: null,
    };
    const failed = {
      ...sound(),
      roastExecutionValidity: {
        state: "CONCERN_RECORDED" as const,
        reasons: ["Scorching was observed."],
      },
      observedDefects: [{ type: "SCORCHING" as const, observed: true, note: null }],
    };
    expect(withTechnicalAssessment(initial, failed).descriptive).toEqual(descriptive);
  });

  it("liking a roast does not imply technical validity", () => {
    const preferred = withPreferenceAssessment<TechnicalRoastAssessment>(
      { technical: null, descriptive, preference: null },
      {
        preference: "LIKED",
        targetFit: "GOOD_FIT",
        worksForBlack: true,
        worksForMilk: false,
        approvedForRepeat: true,
        preferredReference: false,
        notes: null,
      },
    );
    expect(preferred.technical).toBeNull();
  });

  it("updating descriptive sensory data preserves preference and technical state", () => {
    const initial = withPreferenceAssessment<TechnicalRoastAssessment>(
      { technical: sound(), descriptive: null, preference: null },
      {
        preference: "DISLIKED",
        targetFit: "POOR_FIT",
        worksForBlack: true,
        worksForMilk: false,
        approvedForRepeat: false,
        preferredReference: false,
        notes: "Not the requested style.",
      },
    );
    const next = withDescriptiveSensory(initial, descriptive);
    expect(next.technical).toEqual(initial.technical);
    expect(next.preference).toEqual(initial.preference);
  });
});

describe("technical eligibility is use-case-specific", () => {
  it("keeps a technically valid target miss eligible for measurement learning", () => {
    // Target fit is deliberately not an input to this decision.
    expect(technicalEligibilityFor("MEASUREMENT_LEARNING", sound()).status)
      .toBe("ELIGIBLE");
  });

  it("does not turn a timing target miss into a technical defect", () => {
    const assessment = sound();
    expect(assessment.observedDefects).toEqual([]);
    expect(technicalEligibilityFor("MACHINE_CALIBRATION", assessment).status)
      .toBe("ELIGIBLE");
  });

  it("does not materialize profile dry-end or first-crack expectations as observations", () => {
    const assessment = emptyTechnicalAssessment();
    expect(assessment.measuredOutcomes.phaseEvents).toEqual([]);
  });

  it("does not silently admit an observed defect to machine calibration", () => {
    const assessment = {
      ...sound(),
      observedDefects: [{ type: "TIPPING" as const, observed: true, note: "Visible tips." }],
    };
    expect(technicalEligibilityFor("MACHINE_CALIBRATION", assessment)).toEqual({
      status: "NEEDS_REVIEW",
      reasons: ["TIPPING: Visible tips."],
    });
  });

  it("excludes an explicitly incomplete roast from numeric technical uses", () => {
    const assessment = {
      ...sound(),
      mechanicalValidity: {
        ...sound().mechanicalValidity,
        state: "NOT_RECONSTRUCTABLE" as const,
        reachedDrop: false,
        reasons: ["The roast ended before drop."],
      },
    };
    expect(technicalEligibilityFor("MACHINE_CALIBRATION", assessment)).toEqual({
      status: "EXCLUDED",
      reasons: ["The roast ended before drop."],
    });
    expect(technicalEligibilityFor("NARRATIVE_HISTORY", assessment).status).toBe("ELIGIBLE");
  });

  it("keeps technically imperfect roasts in narrative and sensory history", () => {
    const assessment = {
      ...sound(),
      observedDefects: [{ type: "SCORCHING" as const, observed: true, note: null }],
    };
    expect(technicalEligibilityFor("NARRATIVE_HISTORY", assessment).status).toBe("ELIGIBLE");
    expect(technicalEligibilityFor("DESCRIPTIVE_SENSORY", assessment).status).toBe("ELIGIBLE");
  });
});
