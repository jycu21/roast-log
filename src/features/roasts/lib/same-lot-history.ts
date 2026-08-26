import { sameProfile } from "./observed-evidence";

/**
 * A roast of this lot, as history rather than as evidence.
 *
 * THREE different questions live close together and must not merge:
 *
 *   NARRATIVE   "you roasted this lot in March, and it went like this"
 *   NUMERIC     "these readings may be pooled and summarised"
 *   COPYABLE    "this roast may become the basis of the next plan"
 *
 * The first is true of a roast whose batch profile was never recorded. The
 * other two are not. Dropping such a roast from the screen to keep it out of a
 * pool it never enters would lose real history for nothing — and would leave
 * the roaster wondering where a batch they remember went.
 *
 * VISIBLE IS NOT COPYABLE, and this is the easiest place to blur them. A
 * reference roast of this lot at 600 g absolutely belongs on an 800 g plan's
 * screen — "batch 10 · reference at 600 g" is useful to see. It must not win
 * the reference branch, because its numbers are 600 g numbers. Same for a
 * legacy roast still carrying an old APPROVED flag: the flag is a judgement
 * about the coffee, not permission to copy readings across a boundary.
 *
 * So the hard boundary is checked FIRST, before any reference or approval flag
 * is consulted. Task 14 selects among what is already copyable; it never sees
 * a reference it is not allowed to use.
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
  /**
   * Whether it may become the next plan's basis.
   *
   * The SAME boundary as numericEvidence, deliberately derived from one value
   * rather than computed twice — the two can never disagree. Being copyable
   * does not mean it WILL be copied: Task 14 still asks about references,
   * approvals and accepted changes among the roasts that get this far.
   */
  copyable: boolean;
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
      // ONE evaluation feeding both answers. Computing them separately is how
      // a roast ends up excluded from the pool but still copied as a basis.
      const withinBoundary = sameProfile({ machineBatchProfileId }, r);
      return {
        ...r,
        numericEvidence: withinBoundary,
        copyable: withinBoundary,
        excludedBecause: withinBoundary
          ? null
          : r.machineBatchProfileId == null
            ? "Its batch profile was not recorded — shown as history, excluded from machine evidence."
            : "Roasted on a different batch profile — shown as history, excluded from this one's evidence.",
      };
    });
