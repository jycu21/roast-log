import { describe, expect, it } from "vitest";

import { authoredStartingProfiles } from "./batch-profile";
import { CUP_GOAL_OFFSETS } from "./cup-goal";
import { GENERIC_V1 } from "./generic-v1";
import { M10_CONFIG } from "./machine";
import { resolvePlan } from "./resolve-plan";
import { roastTargetBaselineFromProfile } from "./roast-target";

const profile = authoredStartingProfiles(M10_CONFIG)[3]!;

describe("roast-target ownership", () => {
  it("adapts legacy flat storage without changing either value or source", () => {
    expect(roastTargetBaselineFromProfile(profile)).toEqual({
      developmentSeconds: profile.developmentSeconds,
      deltaBtC: profile.deltaBtC,
    });
  });

  it("lets cup goal change finishing targets and cues but not machine controls", () => {
    const resolve = (cupGoal: keyof typeof CUP_GOAL_OFFSETS) => resolvePlan({
      machine: M10_CONFIG,
      profile,
      chargeBias: "STANDARD",
      earlyEnergyBias: "STANDARD",
      cupGoal: CUP_GOAL_OFFSETS[cupGoal],
      heuristic: GENERIC_V1,
    });
    const omni = resolve("OMNI");
    const milk = resolve("MILK");
    expect(milk.resolvedSequence).toEqual(omni.resolvedSequence);
    expect(milk.resolvedTargets.developmentSeconds).not.toEqual(
      omni.resolvedTargets.developmentSeconds,
    );
    expect(milk.resolvedTargets.deltaBtC).not.toEqual(omni.resolvedTargets.deltaBtC);
    expect(milk.resolvedCues.find((cue) => cue.stepId === "s17")?.seconds)
      .toEqual(milk.resolvedTargets.developmentSeconds);
  });
});
