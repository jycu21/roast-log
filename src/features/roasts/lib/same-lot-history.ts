import { sameProfile } from "./observed-evidence";

/**
 * A roast of this lot, as history rather than as evidence.
 *
 * Two different questions live close together and must not merge:
 *
 *   NARRATIVE   "you roasted this lot in March, and it went like this"
 *   NUMERIC     "these readings may be pooled and summarised"
 *
 * The first is true of a roast whose batch profile was never recorded. The
 * second is not. Dropping such a roast from the screen to keep it out of a pool
 * it never enters would lose real history for nothing — and would leave the
 * roaster wondering where a batch they remember went.
 */
export interface HistoryRoast {
  id: string;
  greenLotId: string;
  machineBatchProfileId: string | null;
  batch: string;
  roastDate: string;
  isReference: boolean;
  cuppingVerdict: string;
}

export interface HistoryEntry extends HistoryRoast {
  /** Whether this roast's numbers may enter the current profile's pool. */
  numericEvidence: boolean;
  /** Plain language, shown beside the roast. Null when it does contribute. */
  excludedBecause: string | null;
}

export const sameLotHistory = (
  roasts: readonly HistoryRoast[],
  greenLotId: string,
  machineBatchProfileId: string | null = null,
): HistoryEntry[] =>
  roasts
    .filter((r) => r.greenLotId === greenLotId)
    .map((r) => {
      // The SAME boundary primitive the evidence pools use. Re-deriving it here
      // is how the two answers drift apart.
      const numericEvidence = sameProfile({ machineBatchProfileId }, r);
      return {
        ...r,
        numericEvidence,
        excludedBecause: numericEvidence
          ? null
          : r.machineBatchProfileId == null
            ? "Its batch profile was not recorded — shown as history, excluded from machine evidence."
            : "Roasted on a different batch profile — shown as history, excluded from this one's evidence.",
      };
    });
