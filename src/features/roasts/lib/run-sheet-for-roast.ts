import { buildRunSheet, type RunSheet } from "./run-sheet";
import type { ResolvedStep } from "../../../entities/roast/resolve-plan";
import { resolvePlan, type SavedPlanFields } from "./roast-plan";
import type { MachineBatchProfile } from "../../../entities/roast/batch-profile";
import { M10_CONFIG } from "../../../entities/roast/machine";
import { CUP_GOAL_OFFSETS } from "../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { resolvePlan as resolveMachinePlan } from "../../../entities/roast/resolve-plan";
import type { AcceptedRoastPlanSnapshot } from "../../../shared/api/contracts";

/**
 * Build a run sheet from a saved roast.
 *
 * Extracted because the sheet is reachable from two places that must not drift:
 * its own route, and the sub-overlay inside the edit form. Two call sites
 * assembling the same six arguments by hand is how one of them quietly stops
 * passing the reference roast.
 *
 * Takes the read model loosely so its transport shape can gain fields without
 * this presentational adapter needing to know.
 */
export interface RunSheetRoast {
  batch: string;
  firstCrackTempC?: number | null;
  dropTempC?: number | null;
  greenLot: { name: string };
  /** Null when the roast has no recorded batch profile. */
  batchProfile?: MachineBatchProfile | null;
  savedPlan?: AcceptedRoastPlanSnapshot | null;
  plan?:
    | (SavedPlanFields & {
        referenceRoast?: {
          batch: string;
          turningPointSeconds?: number | null;
          dryEndSeconds?: number | null;
          timing?: {
            firstCrackSeconds?: number | null;
            dropSeconds?: number | null;
          };
          chargeTempC?: number | null;
          firstCrackTempC?: number | null;
          dropTempC?: number | null;
          greenLot: { name: string };
        } | null;
      })
    | null;
}

/**
 * The sheet, plus the sequence it was projected from.
 *
 * The active sheet needs the TRIGGERS to map a marked milestone onto a guide
 * position, and a formatted row has none — the condition text is for reading,
 * not for matching. Returning both keeps the one assembly point rather than
 * having the caller resolve the plan a second time and risk a different answer.
 */
export interface RunSheetForRoast {
  sheet: RunSheet;
  sequence: readonly ResolvedStep[];
}

export function runSheetForRoast(roast: RunSheetRoast): RunSheetForRoast | null {
  const reference = roast.plan?.referenceRoast ?? null;
  const profile = roast.batchProfile ?? null;
  const accepted = roast.savedPlan ?? null;
  const plan = resolvePlan(roast.plan ?? null, profile);

  /**
   * THE ACCEPTED PLAN IS THE SHEET, WHERE THERE IS ONE.
   *
   * Its `resolvedPlan` holds the sequence and the cues, and its
   * `machineSnapshot` holds the channels those setpoints were written for. Both
   * are read from the snapshot rather than rebuilt, so a sheet opened months
   * later shows the plan that was accepted — not what today's profile or
   * today's machine configuration would produce.
   *
   * Only a roast with NO accepted plan falls back to resolving its batch
   * profile, and that path is still M10-shaped: it is the legacy route for
   * roasts logged before plans were snapshotted, and there is no machine
   * snapshot to read for them.
   */
  const resolved =
    accepted?.resolution.resolvedPlan ??
    (profile
      ? resolveMachinePlan({
          machine: M10_CONFIG,
          profile,
          chargeBias: plan?.chargeBias ?? "STANDARD",
          earlyEnergyBias: "STANDARD",
          cupGoal: CUP_GOAL_OFFSETS[plan?.cupGoal ?? "OMNI"],
          heuristic: GENERIC_V1,
        })
      : null);

  // No targets and no sequence means no sheet. One built from nothing would
  // look exactly like one built from something.
  if (!plan || !resolved) return null;

  const sheet = buildRunSheet({
    machine: accepted
      ? { controlChannels: accepted.resolution.machineSnapshot.controlChannels }
      : M10_CONFIG,
    sequence: resolved.resolvedSequence,
    cues: resolved.resolvedCues,
    // A roast with no plan still gets a sheet off its BATCH PROFILE's own
    // defaults, and the header says which it is rather than pretending. With
    // neither there is no sheet — see runSheetForRoast's return type.
    plan,
    lotName: roast.greenLot.name,
    batch: roast.batch,
    reference: reference
      ? {
          batch: reference.batch,
          lotName: reference.greenLot.name,
          turningPointSeconds: reference.turningPointSeconds ?? null,
          dryEndSeconds: reference.dryEndSeconds ?? null,
          firstCrackSeconds: reference.timing?.firstCrackSeconds ?? null,
          dropSeconds: reference.timing?.dropSeconds ?? null,
          chargeTempC: reference.chargeTempC ?? null,
          firstCrackTempC: reference.firstCrackTempC ?? null,
          dropTempC: reference.dropTempC ?? null,
        }
      : null,
  });

  return { sheet, sequence: resolved.resolvedSequence };
}
