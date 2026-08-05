/**
 * SCA 100-point cupping arithmetic.
 *
 * Seven judged attributes plus a fixed 30 for uniformity, clean cup and
 * sweetness. Attributes move in 0.25 steps between 0 and 10.
 *
 * This is live-preview arithmetic for an in-progress cupping form — the same
 * ownership rule as roast metrics (§6). Once a score is recorded, every display
 * reads CuppingScore.total from the API.
 */

export const CUP_ATTRIBUTES = [
  "fragranceAroma",
  "flavour",
  "aftertaste",
  "acidity",
  "body",
  "balance",
  "overall",
] as const;

export type CupAttribute = (typeof CUP_ATTRIBUTES)[number];

export const CUP_ATTRIBUTE_LABELS: Record<CupAttribute, string> = {
  fragranceAroma: "Fragrance / Aroma",
  flavour: "Flavour",
  aftertaste: "Aftertaste",
  acidity: "Acidity",
  body: "Body",
  balance: "Balance",
  overall: "Overall",
};

/** Uniformity 10 + clean cup 10 + sweetness 10, awarded in full by default. */
export const BASE_SCORE = 30;

export const ATTRIBUTE_STEP = 0.25;
export const ATTRIBUTE_MIN = 0;
export const ATTRIBUTE_MAX = 10;

export type CupValues = Record<CupAttribute, number>;

/** A fresh sheet sits at the midpoint, matching the design's opening state. */
export const newCupValues = (): CupValues => ({
  fragranceAroma: 5,
  flavour: 5,
  aftertaste: 5,
  acidity: 5,
  body: 5,
  balance: 5,
  overall: 5,
});

/** Snap to the 0.25 grid and clamp. Used by every +/- control. */
export const snapAttribute = (value: number): number =>
  Math.min(
    ATTRIBUTE_MAX,
    Math.max(ATTRIBUTE_MIN, Math.round(value / ATTRIBUTE_STEP) * ATTRIBUTE_STEP),
  );

export const bumpAttribute = (value: number, delta: number): number =>
  snapAttribute(value + delta);

export const judgedTotal = (values: CupValues): number =>
  CUP_ATTRIBUTES.reduce((sum, key) => sum + values[key], 0);

export const cupTotal = (values: CupValues): number =>
  BASE_SCORE + judgedTotal(values);
