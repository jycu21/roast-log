/**
 * Two different actions with two different bars. Conflating them makes same-lot
 * adoption impossible, which an earlier draft did.
 *
 *   USE FOR THIS PLAN            everyday. One plan. Promotes nothing.
 *   REVIEW FOR MACHINE DEFAULT   strong. Changes what the machine claims.
 */

export interface Reading {
  roastId: string;
  batch: string;
  greenLotId: string;
  value: number;
}

/**
 * The bar for a MACHINE DEFAULT, and what it is for.
 *
 * It must span multiple coffees, because the claim is about the PROFILE, not
 * about one lot: six roasts of one Sumatra say something about that Sumatra.
 */
export const MACHINE_DEFAULT_THRESHOLD = { roasts: 6, distinctLots: 2 } as const;

export interface UseForThisPlan {
  available: boolean;
  /** The reading that would be adopted — one named roast's, never a summary. */
  value: number | null;
  options: readonly Reading[];
  summary: string;
}

export interface ReviewForMachineDefault {
  available: boolean;
  /** Always true when available. Crossing a threshold writes nothing. */
  requiresApproval: boolean;
  reason: string | null;
  evidenceReviewed: {
    measurement: string;
    n: number;
    distinctLots: number;
    values: readonly number[];
  } | null;
}

export const adoptionOffers = (input: {
  measurement: string;
  /** This exact lot, on this profile. */
  sameLot: readonly Reading[];
  /** Every lot on this profile, including this one. */
  sameProfile: readonly Reading[];
}): { useForThisPlan: UseForThisPlan; reviewForMachineDefault: ReviewForMachineDefault } => {
  const { measurement, sameLot, sameProfile } = input;

  const distinctLots = new Set(sameProfile.map((r) => r.greenLotId)).size;
  const meetsBar =
    sameProfile.length >= MACHINE_DEFAULT_THRESHOLD.roasts &&
    distinctLots >= MACHINE_DEFAULT_THRESHOLD.distinctLots;

  return {
    /**
     * The 6/2 threshold DOES NOT APPLY here. Same-lot evidence can never have
     * two unique coffees — it is one coffee by definition — so requiring two
     * would block adoption exactly where the evidence is strongest.
     *
     * What is offered is ONE ROAST'S reading. Showing 166, 168, 167 and
     * adopting "167" would adopt a value nobody roasted.
     */
    useForThisPlan: {
      available: sameLot.length > 0,
      value: sameLot[0]?.value ?? null,
      options: sameLot,
      summary:
        sameLot.length === 0
          ? "No reading for this lot on this profile yet."
          : `This lot on this profile: ${sameLot.map((r) => r.value).join(", ")} — batches ${sameLot.map((r) => r.batch).join(", ")}.`,
    },

    reviewForMachineDefault: {
      available: meetsBar,
      // Crossing the threshold makes a BUTTON APPEAR. It writes nothing, ever.
      requiresApproval: true,
      reason: meetsBar
        ? null
        : distinctLots < MACHINE_DEFAULT_THRESHOLD.distinctLots
          ? "A machine default is a claim about the profile, so it needs multiple coffees — this is one coffee."
          : `Needs ${MACHINE_DEFAULT_THRESHOLD.roasts} roasts on this profile; there are ${sameProfile.length}.`,
      evidenceReviewed: meetsBar
        ? {
            measurement,
            n: sameProfile.length,
            distinctLots,
            values: sameProfile.map((r) => r.value),
          }
        : null,
    },
  };
};
