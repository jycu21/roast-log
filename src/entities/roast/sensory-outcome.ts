import type { OutcomeValue } from "./outcome";

export interface DescriptiveSensoryResult {
  structuredOutcomes: readonly OutcomeValue[];
  flavourDescriptors: readonly string[];
  acidity: number | null;
  sweetness: number | null;
  bitterness: number | null;
  body: number | null;
  clarity: number | null;
  roastiness: number | null;
  aftertaste: number | null;
  notes: string | null;
}

export const PREFERENCE_VALUES = ["LIKED", "NEUTRAL", "DISLIKED"] as const;
export type PreferenceValue = (typeof PREFERENCE_VALUES)[number];

export const TARGET_FIT_VALUES = ["GOOD_FIT", "PARTIAL_FIT", "POOR_FIT"] as const;
export type TargetFitValue = (typeof TARGET_FIT_VALUES)[number];

export interface SensoryPreferenceAssessment {
  preference: PreferenceValue | null;
  targetFit: TargetFitValue | null;
  worksForBlack: boolean | null;
  worksForMilk: boolean | null;
  approvedForRepeat: boolean | null;
  preferredReference: boolean | null;
  notes: string | null;
}

/** The three outcome-learning axes are immutable siblings, not a score. */
export interface RoastOutcomeSnapshot<TTechnical> {
  technical: TTechnical | null;
  descriptive: DescriptiveSensoryResult | null;
  preference: SensoryPreferenceAssessment | null;
}

export const withTechnicalAssessment = <TTechnical>(
  current: RoastOutcomeSnapshot<TTechnical>,
  technical: TTechnical,
): RoastOutcomeSnapshot<TTechnical> => ({ ...current, technical });

export const withDescriptiveSensory = <TTechnical>(
  current: RoastOutcomeSnapshot<TTechnical>,
  descriptive: DescriptiveSensoryResult,
): RoastOutcomeSnapshot<TTechnical> => ({ ...current, descriptive });

export const withPreferenceAssessment = <TTechnical>(
  current: RoastOutcomeSnapshot<TTechnical>,
  preference: SensoryPreferenceAssessment,
): RoastOutcomeSnapshot<TTechnical> => ({ ...current, preference });
