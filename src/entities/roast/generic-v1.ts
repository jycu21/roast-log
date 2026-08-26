import type { BiasValue } from "./batch-profile";

/**
 * The cold-start rule for a coffee nothing has been roasted of yet.
 *
 * Packaged as ONE VERSIONED POLICY rather than a handful of loose exports. The
 * history correction must depend on *the selected heuristic's* policy — if it
 * imported these bands directly it would stop being history-correction logic
 * and become "history correction that assumes generic-v1", and a second family
 * would silently inherit rules nobody chose for it.
 */

export const BANDS = ["LOW", "MID", "HIGH"] as const;
export type BandValue = (typeof BANDS)[number];

export type BaseProcessValue =
  | "WASHED"
  | "NATURAL"
  | "HONEY_PULPED_NATURAL"
  | "WET_HULLED"
  | "UNKNOWN_OTHER";

export interface ProcessingTrait {
  type: string;
  label?: string;
}

export interface GreenFeature {
  key: string;
  value: number;
}

export interface GreenCoffeeFeatures {
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
  baseProcess: BaseProcessValue;
  processingTraits: readonly ProcessingTrait[];
  /** Recorded but not yet understood by any rule. */
  extra: readonly GreenFeature[];
}

export interface DecisionRow {
  signal: string;
  /** Reads either "845 g/L · high band" or "not recorded". Never both. */
  detail: string;
  /** Null when the measurement is absent — which is NOT the same as MID. */
  band: BandValue | null;
  step: -1 | 0 | 1;
}

export interface FeatureValue {
  name: string;
  value: number;
}

export interface FirstRoastDecision {
  heuristicId: string;
  heuristicVersion: string;
  chargeBias: BiasValue;
  earlyEnergyBias: BiasValue;
  chargeRows: readonly DecisionRow[];
  earlyEnergyRows: readonly DecisionRow[];
  /** Neutral lines the roaster may act on. Nothing here moved a number. */
  context: readonly string[];
  featuresUsed: readonly FeatureValue[];
  featuresIgnored: readonly FeatureValue[];
}

/**
 * Cold-start policy, not validated physics.
 *
 * Placed near the middle of the common specialty range and explicitly
 * replaceable from observed data — these are the first thing real roasts should
 * overturn. They are also reused as the relevance boundary for history voting,
 * so replacing them replaces both in one edit.
 */
export const DENSITY_BANDS = { lowBelow: 750, highAbove: 820 } as const;
export const MOISTURE_BANDS = { lowBelow: 10.0, highAbove: 11.0 } as const;

const bandOf =
  (edges: { lowBelow: number; highAbove: number }) =>
  (value: number | null): BandValue | null =>
    value == null
      ? null // ABSENT. Never MID — that would assert a measurement nobody made.
      : value < edges.lowBelow
        ? "LOW"
        : value > edges.highAbove
          ? "HIGH"
          : "MID";

export const densityBand = bandOf(DENSITY_BANDS);
export const moistureBand = bandOf(MOISTURE_BANDS);

const STEP: Record<BandValue, -1 | 0 | 1> = { LOW: -1, MID: 0, HIGH: 1 };

const BIAS_BY_STEP: Record<-1 | 0 | 1, BiasValue> = {
  [-1]: "GENTLER",
  0: "STANDARD",
  1: "STRONGER",
};

/**
 * One row, saying which of two very different STANDARDs this is.
 *
 * "STANDARD because the measurement is mid-band" and "STANDARD because there is
 * no measurement" produce the same bias and are not the same reasoning. A
 * review that cannot tell them apart cannot judge the rule.
 */
const row = (
  signal: string,
  value: number | null,
  band: BandValue | null,
  unit: string,
): DecisionRow => ({
  signal,
  detail: value == null ? "not recorded" : `${value} ${unit} · ${band?.toLowerCase()} band`,
  band,
  step: band == null ? 0 : STEP[band],
});

const TRAIT_LABEL: Record<string, string> = {
  ANAEROBIC: "Anaerobic",
  CARBONIC_MACERATION: "Carbonic maceration",
  EXTENDED_FERMENTATION: "Extended fermentation",
  YEAST_INOCULATED: "Yeast inoculated",
  THERMAL_SHOCK: "Thermal shock",
  CO_FERMENTED: "Co-fermented",
  DECAF: "Decaf",
};

const PROCESS_LABEL: Record<BaseProcessValue, string> = {
  WASHED: "Washed",
  NATURAL: "Natural",
  HONEY_PULPED_NATURAL: "Honey / pulped natural",
  WET_HULLED: "Wet-hulled",
  UNKNOWN_OTHER: "Process not recorded",
};

/**
 * Context lines. These move NO number, and the wording matters as much as the
 * arithmetic: "Natural — watch for scorching" is folklore demoted to advice,
 * still telling the roaster the app knows something it does not.
 */
const contextFor = (features: GreenCoffeeFeatures): string[] => [
  features.baseProcess === "UNKNOWN_OTHER"
    ? "Process not recorded — listed on density and moisture only."
    : `${PROCESS_LABEL[features.baseProcess]} process — shown as context; no automatic adjustment in generic-v1.`,
  ...features.processingTraits.map(
    (t) => `${t.label ?? TRAIT_LABEL[t.type] ?? t.type} — no rule yet`,
  ),
];

const choose = (features: GreenCoffeeFeatures): FirstRoastDecision => {
  const dBand = densityBand(features.densityGramsPerLitre);
  const mBand = moistureBand(features.moisturePct);

  const chargeRows = [row("Density", features.densityGramsPerLitre, dBand, "g/L")];
  const earlyEnergyRows = [row("Moisture", features.moisturePct, mBand, "%")];

  // Only measurements that ACTUALLY MOVED THE RULE. An absent value did not.
  const featuresUsed: FeatureValue[] = [];
  if (features.densityGramsPerLitre != null)
    featuresUsed.push({ name: "densityGramsPerLitre", value: features.densityGramsPerLitre });
  if (features.moisturePct != null)
    featuresUsed.push({ name: "moisturePct", value: features.moisturePct });

  return {
    heuristicId: GENERIC_V1.id,
    heuristicVersion: GENERIC_V1.version,
    chargeBias: BIAS_BY_STEP[chargeRows[0]!.step],
    earlyEnergyBias: BIAS_BY_STEP[earlyEnergyRows[0]!.step],
    chargeRows,
    earlyEnergyRows,
    context: contextFor(features),
    featuresUsed,
    // The VALUE, not just the name. Deciding later whether v2 should read water
    // activity needs the number; knowing the field existed is nearly useless,
    // and these roasts are the evidence that decision would rest on.
    featuresIgnored: features.extra.map((f) => ({ name: f.key, value: f.value })),
  };
};

export interface AxisVotingPolicy {
  /** The measurement this axis is judged on. */
  measurement: keyof GreenCoffeeFeatures;
  band: (value: number | null) => BandValue | null;
  /** Same band as the target, on this axis's own measurement. */
  eligible: (targetValue: number | null, candidateValue: number | null) => boolean;
}

const axisPolicy = (
  measurement: keyof GreenCoffeeFeatures,
  band: (value: number | null) => BandValue | null,
): AxisVotingPolicy => ({
  measurement,
  band,
  eligible: (targetValue, candidateValue) => {
    const target = band(targetValue);
    // A missing measurement is not a band. No density on either side means no
    // charge vote, however near the lot is on moisture.
    return target != null && target === band(candidateValue);
  },
});

export const GENERIC_V1 = {
  id: "generic-v1",
  version: "1.0.0",

  densityBand,
  moistureBand,
  choose,

  /**
   * Which shortlist reasons grant a vote, and what each axis is judged on.
   *
   * Only the questions that compare MEASUREMENTS. generic-v1 moves a decision on
   * density and moisture, so letting a process match correct that decision would
   * smuggle in through the back door exactly the process rule this heuristic
   * refuses to admit through the front.
   */
  votingPolicy: {
    reasons: ["NEAREST_DENSITY", "NEAREST_MOISTURE"] as const,
    charge: axisPolicy("densityGramsPerLitre", densityBand),
    earlyEnergy: axisPolicy("moisturePct", moistureBand),
  },
} as const;
