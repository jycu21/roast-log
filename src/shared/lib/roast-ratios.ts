/** Development time ratio, as a fraction: (drop - FC) / drop. Times in seconds. */
export const dtrFraction = (
  firstCrackSeconds: number | null,
  dropSeconds: number | null,
): number | null => {
  if (firstCrackSeconds === null || dropSeconds === null) return null;
  if (dropSeconds <= 0 || dropSeconds <= firstCrackSeconds) return null;
  return (dropSeconds - firstCrackSeconds) / dropSeconds;
};

/** Weight loss, as a fraction: (charge - roasted) / charge. Weights in grams. */
export const weightLossFraction = (
  chargeGrams: number | null,
  roastedGrams: number | null,
): number | null => {
  if (chargeGrams === null || roastedGrams === null || chargeGrams <= 0 || roastedGrams <= 0 || roastedGrams > chargeGrams) return null;
  return (chargeGrams - roastedGrams) / chargeGrams;
};

export const percentage = (fraction: number | null): number | null =>
  fraction === null ? null : fraction * 100;
