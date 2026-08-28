import type { RoastEvent } from "../../shared/api/contracts";
import { canonicalEventFor } from "./roast-event";

export interface RoastMetricFacts {
  events: readonly RoastEvent[];
  greenInGrams: number | null;
  roastedOutGrams: number | null;
  firstCrackTempC: number | null;
  dropTempC: number | null;
}

export interface DerivedRoastMetrics {
  timing: {
    firstCrackSeconds: number | null;
    firstCrackSource: RoastEvent["captureSource"] | null;
    dropSeconds: number | null;
    dropSource: RoastEvent["captureSource"] | null;
  };
  metrics: {
    weightLossPct: number | null;
    developmentSeconds: number | null;
    totalSeconds: number | null;
    dtrPct: number | null;
    deltaBtC: number | null;
  };
}

/** One server-owned projection for list, detail and comparison reads. */
export const deriveRoastMetrics = (
  facts: RoastMetricFacts,
): DerivedRoastMetrics => {
  const firstCrack = canonicalEventFor(facts.events, "FIRST_CRACK_START");
  const drop = canonicalEventFor(facts.events, "DROP");
  const firstCrackSeconds = firstCrack?.atSeconds ?? null;
  const dropSeconds = drop?.atSeconds ?? null;
  const developmentSeconds =
    firstCrackSeconds !== null &&
    dropSeconds !== null &&
    dropSeconds > firstCrackSeconds
      ? dropSeconds - firstCrackSeconds
      : null;
  const totalSeconds = dropSeconds !== null && dropSeconds > 0 ? dropSeconds : null;
  const weightLossPct =
    facts.greenInGrams !== null &&
    facts.roastedOutGrams !== null &&
    facts.greenInGrams > 0 &&
    facts.roastedOutGrams > 0 &&
    facts.roastedOutGrams <= facts.greenInGrams
      ? ((facts.greenInGrams - facts.roastedOutGrams) / facts.greenInGrams) * 100
      : null;
  const deltaBtC =
    facts.firstCrackTempC !== null && facts.dropTempC !== null
      ? facts.dropTempC - facts.firstCrackTempC
      : null;
  return {
    timing: {
      firstCrackSeconds,
      firstCrackSource: firstCrack?.captureSource ?? null,
      dropSeconds,
      dropSource: drop?.captureSource ?? null,
    },
    metrics: {
      weightLossPct,
      developmentSeconds,
      totalSeconds,
      dtrPct:
        developmentSeconds !== null && totalSeconds !== null
          ? (developmentSeconds / totalSeconds) * 100
          : null,
      deltaBtC,
    },
  };
};
