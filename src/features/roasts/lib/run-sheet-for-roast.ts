import { buildRunSheet, type RunSheet } from "./run-sheet";
import { resolvePlan, type SavedPlanFields } from "./roast-plan";
import type { MachineBatchProfile } from "../../../entities/roast/batch-profile";

/**
 * Build a run sheet from a saved roast.
 *
 * Extracted because the sheet is reachable from two places that must not drift:
 * its own route, and the sub-overlay inside the edit form. Two call sites
 * assembling the same six arguments by hand is how one of them quietly stops
 * passing the reference roast.
 *
 * Takes the query result loosely rather than a generated type, so the codegen
 * shape can gain fields without this needing to know.
 */
export interface RunSheetRoast {
  batch: string;
  firstCrackTempC?: number | null;
  dropTempC?: number | null;
  greenLot: { name: string };
  /** Null when the roast has no recorded batch profile. */
  batchProfile?: MachineBatchProfile | null;
  plan?:
    | (SavedPlanFields & {
        referenceRoast?: {
          batch: string;
          turningPointSeconds?: number | null;
          dryEndSeconds?: number | null;
          firstCrackSeconds?: number | null;
          dropSeconds?: number | null;
          chargeTempC?: number | null;
          firstCrackTempC?: number | null;
          dropTempC?: number | null;
          greenLot: { name: string };
        } | null;
      })
    | null;
}

export function runSheetForRoast(roast: RunSheetRoast): RunSheet | null {
  const reference = roast.plan?.referenceRoast ?? null;
  const plan = resolvePlan(roast.plan ?? null, roast.batchProfile ?? null);
  // No plan and no profile means no targets. A sheet built from nothing would
  // look exactly like a sheet built from something.
  if (!plan) return null;

  return buildRunSheet({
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
          firstCrackSeconds: reference.firstCrackSeconds ?? null,
          dropSeconds: reference.dropSeconds ?? null,
          chargeTempC: reference.chargeTempC ?? null,
          firstCrackTempC: reference.firstCrackTempC ?? null,
          dropTempC: reference.dropTempC ?? null,
        }
      : null,
    // This roast's own bead temperatures, once it has been logged. Before that
    // the sheet asks for a first crack reading rather than inventing one.
    lastLoggedBeadTemps:
      roast.firstCrackTempC != null && roast.dropTempC != null
        ? {
            firstCrackTempC: roast.firstCrackTempC,
            dropTempC: roast.dropTempC,
          }
        : null,
  });
}
