import { buildRunSheet, type RunSheet } from "./run-sheet";
import { resolvePlan, type SavedPlanFields } from "./roast-plan";
import type { HeatToleranceValue } from "../../../entities/green-lot/heat-tolerance";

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
  greenLot: { name: string; heatTolerance: HeatToleranceValue };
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

export function runSheetForRoast(roast: RunSheetRoast): RunSheet {
  const reference = roast.plan?.referenceRoast ?? null;

  return buildRunSheet({
    // A roast with no plan still gets a sheet, off the lot's tolerance
    // defaults — and the header says which it is rather than pretending.
    plan: resolvePlan(roast.plan ?? null, roast.greenLot.heatTolerance),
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
