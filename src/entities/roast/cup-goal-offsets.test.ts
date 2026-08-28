import { describe, expect, it } from "vitest";

import { CUP_GOALS, CUP_GOAL_OFFSETS, type CupGoalValue } from "./cup-goal";
import { sourced } from "./number-source";
import { applyGoalOffsets } from "./resolve-plan";
import { roastTargetBaselineFromProfile } from "./roast-target";

/**
 * The absolute table as it stood before the migration, verbatim.
 *
 * The migration's claim is "change the representation, move no number", and
 * that is only testable against a frozen copy of what was there.
 */
const BEFORE: Record<CupGoalValue, { maillard: [number, number]; development: [number, number]; deltaBt: [number, number] }> = {
  CLARITY:      { maillard: [165, 185], development: [65, 75], deltaBt: [4, 5] },
  FRUITY_BLACK: { maillard: [180, 195], development: [70, 85], deltaBt: [5, 6] },
  OMNI:         { maillard: [185, 205], development: [75, 90], deltaBt: [6, 7] },
  BODY_BLACK:   { maillard: [195, 210], development: [75, 90], deltaBt: [6, 7] },
  MILK:         { maillard: [200, 220], development: [85, 95], deltaBt: [7, 8] },
};

/** The seeded profile, whose base IS the old omni row. */
const seededProfile = {
  dryingSeconds: sourced({ min: 315, max: 335 }, "STARTING_GUESS" as const),
  maillardSeconds: sourced({ min: 185, max: 205 }, "STARTING_GUESS" as const),
  developmentSeconds: sourced({ min: 75, max: 90 }, "STARTING_GUESS" as const),
  deltaBtC: sourced({ min: 6, max: 7 }, "STARTING_GUESS" as const),
};

describe("the migration moves no existing number", () => {
  // Not just OMNI. OMNI's offsets are [0,0] everywhere, so an OMNI-only test
  // stays green through a reversed offset, a bound applied to both ends, or a
  // goal derived relative to the wrong baseline.
  it.each(CUP_GOALS)("reproduces the old %s row exactly", (goal) => {
    const t = applyGoalOffsets(seededProfile, roastTargetBaselineFromProfile(seededProfile), CUP_GOAL_OFFSETS[goal]);
    const was = BEFORE[goal];
    expect(t.maillardSeconds).toEqual({ min: was.maillard[0], max: was.maillard[1] });
    expect(t.developmentSeconds).toEqual({ min: was.development[0], max: was.development[1] });
    expect(t.deltaBtC).toEqual({ min: was.deltaBt[0], max: was.deltaBt[1] });
  });

  it("offsets each BOUND separately, because four of five goals need it", () => {
    // CLARITY development was 65-75 against an omni 75-90: -10 on the low
    // bound and -15 on the high. A single scalar per phase cannot express it.
    expect(CUP_GOAL_OFFSETS.CLARITY.developmentSeconds.value).toEqual({ min: -10, max: -15 });
    expect(CUP_GOAL_OFFSETS.BODY_BLACK.maillardSeconds.value).toEqual({ min: 10, max: 5 });
  });

  it("makes OMNI the zero point, which is what the profile base holds", () => {
    for (const phase of ["maillardSeconds", "developmentSeconds", "deltaBtC"] as const)
      expect(CUP_GOAL_OFFSETS.OMNI[phase].value).toEqual({ min: 0, max: 0 });
  });

  it("leaves drying alone — no cup goal claims to move it", () => {
    const t = applyGoalOffsets(seededProfile, roastTargetBaselineFromProfile(seededProfile), CUP_GOAL_OFFSETS.MILK);
    expect(t.dryingSeconds).toEqual({ min: 315, max: 335 });
  });
});

describe("an offset is an authored hypothesis, and says so", () => {
  it("labels every offset a starting guess", () => {
    for (const goal of CUP_GOALS)
      for (const phase of ["maillardSeconds", "developmentSeconds", "deltaBtC"] as const)
        expect(CUP_GOAL_OFFSETS[goal][phase].source).toBe("STARTING_GUESS");
  });

  it("does not let a calibrated base upgrade a guessed offset", () => {
    // Precise arithmetic cannot upgrade weak evidence — the same rule that
    // keeps a 177.6 degree Maillard cue a starting guess.
    const calibrated = {
      ...seededProfile,
      developmentSeconds: sourced({ min: 80, max: 90 }, "MACHINE_DEFAULT" as const),
    };
    const t = applyGoalOffsets(calibrated, roastTargetBaselineFromProfile(calibrated), CUP_GOAL_OFFSETS.MILK);
    expect(t.developmentSeconds).toEqual({ min: 90, max: 95 });
    expect(t.sources.developmentSeconds).toBe("STARTING_GUESS");
  });

  it("reaches CALCULATED only when both inputs are past guessing", () => {
    const calibrated = {
      ...seededProfile,
      developmentSeconds: sourced({ min: 80, max: 90 }, "MACHINE_DEFAULT" as const),
    };
    const measuredOffset = {
      ...CUP_GOAL_OFFSETS.MILK,
      developmentSeconds: sourced({ min: 10, max: 5 }, "MEASURED" as const),
    };
    expect(applyGoalOffsets(calibrated, roastTargetBaselineFromProfile(calibrated), measuredOffset).sources.developmentSeconds)
      .toBe("CALCULATED");
  });

  it("keeps a guessed base a guess however strong the offset", () => {
    const measuredOffset = {
      ...CUP_GOAL_OFFSETS.MILK,
      developmentSeconds: sourced({ min: 10, max: 5 }, "MEASURED" as const),
    };
    expect(applyGoalOffsets(seededProfile, roastTargetBaselineFromProfile(seededProfile), measuredOffset).sources.developmentSeconds)
      .toBe("STARTING_GUESS");
  });

  it("carries the profile's own source when the offset is zero", () => {
    // OMNI adds nothing, but the result is still a composition of two inputs.
    const t = applyGoalOffsets(seededProfile, roastTargetBaselineFromProfile(seededProfile), CUP_GOAL_OFFSETS.OMNI);
    expect(t.sources.developmentSeconds).toBe("STARTING_GUESS");
  });

  it("labels drying with the profile's own source, untouched", () => {
    const t = applyGoalOffsets(seededProfile, roastTargetBaselineFromProfile(seededProfile), CUP_GOAL_OFFSETS.MILK);
    expect(t.sources.dryingSeconds).toBe("STARTING_GUESS");
  });
});
