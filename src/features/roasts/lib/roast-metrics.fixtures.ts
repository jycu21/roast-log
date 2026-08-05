/**
 * Derived-metric fixtures — scaffold §6.
 *
 * Share this file with the API's own tests. The whole point of naming one owner
 * for weight loss, development time and DTR is that the two implementations
 * cannot silently disagree; identical fixtures on both sides is what turns a
 * disagreement into a failing test instead of a wrong batch comparison.
 *
 * Values are taken from the seeded batches, so they are also checkable by hand
 * against the roast log.
 */
export interface MetricFixture {
  name: string;
  greenInGrams: number | null;
  roastedOutGrams: number | null;
  firstCrackSeconds: number | null;
  dropSeconds: number | null;
  expected: {
    weightLossPct: number | undefined;
    developmentSeconds: number | undefined;
    dtrPct: number | undefined;
  };
}

export const METRIC_FIXTURES: MetricFixture[] = [
  {
    name: "batch 01 — 600 g in, 512 g out, FC 7:44, drop 9:28",
    greenInGrams: 600,
    roastedOutGrams: 512,
    firstCrackSeconds: 464,
    dropSeconds: 568,
    expected: {
      weightLossPct: 14.666666666666666,
      developmentSeconds: 104,
      dtrPct: 18.30985915492958,
    },
  },
  {
    name: "batch 09 — underdeveloped, DTR just under 16",
    greenInGrams: 600,
    roastedOutGrams: 512,
    firstCrackSeconds: 510,
    dropSeconds: 606,
    expected: {
      weightLossPct: 14.666666666666666,
      developmentSeconds: 96,
      dtrPct: 15.841584158415841,
    },
  },
  {
    name: "draft — logged mid-roast, no weights yet",
    greenInGrams: 600,
    roastedOutGrams: null,
    firstCrackSeconds: 486,
    dropSeconds: 584,
    expected: {
      weightLossPct: undefined,
      developmentSeconds: 98,
      dtrPct: 16.780821917808218,
    },
  },
  {
    name: "no curve recorded at all",
    greenInGrams: 600,
    roastedOutGrams: 512,
    firstCrackSeconds: null,
    dropSeconds: null,
    expected: {
      weightLossPct: 14.666666666666666,
      developmentSeconds: undefined,
      dtrPct: undefined,
    },
  },
  {
    name: "impossible: more out than in — a typo, not a gain",
    greenInGrams: 500,
    roastedOutGrams: 600,
    firstCrackSeconds: 400,
    dropSeconds: 500,
    expected: {
      weightLossPct: undefined,
      developmentSeconds: 100,
      dtrPct: 20,
    },
  },
  {
    name: "impossible: first crack after drop",
    greenInGrams: 600,
    roastedOutGrams: 512,
    firstCrackSeconds: 600,
    dropSeconds: 560,
    expected: {
      weightLossPct: 14.666666666666666,
      developmentSeconds: undefined,
      dtrPct: undefined,
    },
  },
];
