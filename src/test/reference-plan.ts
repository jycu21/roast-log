import { authoredStartingProfiles } from "../entities/roast/batch-profile";
import { CUP_GOAL_OFFSETS } from "../entities/roast/cup-goal";
import { GENERIC_V1 } from "../entities/roast/generic-v1";
import { M10_CONFIG } from "../entities/roast/machine";
import { resolvePlan } from "../entities/roast/resolve-plan";
import { resolvePlanOperation } from "../features/roasts/lib/resolve-plan-operation";
import { ResolvePlanResponseSchema } from "../shared/api/contracts";

// A previously approved reference for persistence tests. No green rule runs.
export function referencePlan(lotId: string, profileId: string, grams = 800) {
  const profile = { ...authoredStartingProfiles(M10_CONFIG).find(p => p.nominalBatchSizeG === grams)!, id: profileId };
  const lot = { id: lotId, name: lotId, process: null, densityGramsPerLitre: null, moisturePct: null };
  const resolvedPlan = resolvePlan({
    machine: M10_CONFIG, profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD",
    cupGoal: CUP_GOAL_OFFSETS.OMNI, heuristic: GENERIC_V1,
  });
  return ResolvePlanResponseSchema.parse(resolvePlanOperation({
    request: { greenLotId: lotId, machineBatchProfileId: profileId, cupGoal: "OMNI" },
    repository: {
      profileById: () => profile, machineForProfile: () => M10_CONFIG, lotById: () => lot, lots: () => [lot],
      roasts: () => [{
        id: "fixture", batch: "fixture", roastDate: "2026-07-01", greenLotId: lotId,
        machineBatchProfileId: profileId, cuppingVerdict: "APPROVED", isReference: true,
        reachedDrop: true, corrections: [], advisorState: null, acceptedChange: null,
        planSnapshot: { resolvedPlan, decision: {
          heuristicId: GENERIC_V1.id, heuristicVersion: GENERIC_V1.version,
          machineBatchProfileId: profileId, profileRevision: profile.revision, cupGoal: "OMNI",
          finalChargeBias: "STANDARD", finalEarlyEnergyBias: "STANDARD",
        } },
      }],
    },
  }));
}
