import type { BandValue } from "../../../entities/roast/generic-v1";

/**
 * A shortlist of separately-answerable questions, NOT a ranking.
 *
 * No total order and no score. Ordering density against moisture needs a
 * weight, nothing supports one, and a weight buried in a scoring function is
 * less visible than one in a table. Two drafts failed here — first with
 * invented tolerance tiers, then with a RANK_BY list that never said how the
 * two trade off.
 *
 * DEDUPLICATE THE COFFEE, KEEP EVERY REASON. A coffee answering three questions
 * reads "nearest by density · nearest by moisture · also washed"; discarding
 * all but the first throws away exactly what makes the panel worth reading.
 */

export interface ShortlistCandidate {
  lotId: string;
  name: string;
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
  baseProcess: string;
  processingTraits: readonly { type: string }[];
  isReference: boolean;
  approved: boolean;
  lastRoastDate: string;
}

export type ShortlistReason =
  | "NEAREST_DENSITY"
  | "NEAREST_MOISTURE"
  | "SAME_BASE_PROCESS"
  | "SHARED_PROCESSING_TRAITS";

export interface ShortlistEntry {
  lotId: string;
  name: string;
  reasons: readonly ShortlistReason[];
  differences: {
    densityGramsPerLitre: number | null;
    moisturePct: number | null;
    sameBaseProcess: boolean;
  };
  /** Per axis — see history-correction. Being listed grants neither. */
  mayVoteOnCharge: boolean;
  mayVoteOnEarlyEnergy: boolean;
  band: { density: BandValue | null; moisture: BandValue | null };
}

/**
 * UI DISPLAY POLICY, NOT ROASTING SCIENCE — how many rows fit before the panel
 * stops being readable. It is not a statement that a fourth same-process coffee
 * is incomparable.
 */
export const SHORTLIST_PROCESS_LIMIT = 3;

interface Heuristic {
  votingPolicy: {
    charge: { eligible: (t: number | null, c: number | null) => boolean; band: (v: number | null) => BandValue | null };
    earlyEnergy: { eligible: (t: number | null, c: number | null) => boolean; band: (v: number | null) => BandValue | null };
  };
}

const nearestBy = (
  candidates: readonly ShortlistCandidate[],
  targetValue: number | null,
  read: (c: ShortlistCandidate) => number | null,
): ShortlistCandidate | null => {
  if (targetValue == null) return null;
  // A lot missing the measurement cannot answer the question at all. This is
  // what makes density and moisture the highest-value fields to enter.
  const measured = candidates.filter((c) => read(c) != null);
  if (measured.length === 0) return null;
  return measured.reduce((best, c) =>
    Math.abs(read(c)! - targetValue) < Math.abs(read(best)! - targetValue) ||
    (Math.abs(read(c)! - targetValue) === Math.abs(read(best)! - targetValue) &&
      c.lastRoastDate > best.lastRoastDate)
      ? c
      : best,
  );
};

const byStanding = (a: ShortlistCandidate, b: ShortlistCandidate): number =>
  Number(b.isReference) - Number(a.isReference) ||
  Number(b.approved) - Number(a.approved) ||
  b.lastRoastDate.localeCompare(a.lastRoastDate);

export const relevantCoffees = (input: {
  target: {
    densityGramsPerLitre: number | null;
    moisturePct: number | null;
    baseProcess: string;
    processingTraits: readonly { type: string }[];
  };
  candidates: readonly ShortlistCandidate[];
  heuristic: Heuristic;
}): ShortlistEntry[] => {
  const { target, candidates, heuristic } = input;
  const reasons = new Map<string, ShortlistReason[]>();

  const add = (lotId: string, reason: ShortlistReason) => {
    const list = reasons.get(lotId) ?? [];
    if (!list.includes(reason)) list.push(reason);
    reasons.set(lotId, list);
  };

  const density = nearestBy(candidates, target.densityGramsPerLitre, (c) => c.densityGramsPerLitre);
  if (density) add(density.lotId, "NEAREST_DENSITY");
  const moisture = nearestBy(candidates, target.moisturePct, (c) => c.moisturePct);
  if (moisture) add(moisture.lotId, "NEAREST_MOISTURE");

  // An unrecorded process contributes ZERO — neither a wildcard nor an
  // unknown-only island.
  if (target.baseProcess !== "UNKNOWN_OTHER")
    for (const c of candidates
      .filter((c) => c.baseProcess === target.baseProcess)
      .sort(byStanding)
      .slice(0, SHORTLIST_PROCESS_LIMIT))
      add(c.lotId, "SAME_BASE_PROCESS");

  // Both sides must have recorded a trait. Two empty lists share nothing —
  // including with each other.
  //
  // The size guard below is REDUNDANT with the `some` beneath it (an empty
  // target set makes every membership test false) and survives mutation. It
  // stays because it states the rule the inner filter only implies.
  const targetTraits = new Set(target.processingTraits.map((t) => t.type));
  if (targetTraits.size > 0)
    for (const c of candidates
      .filter((c) => c.processingTraits.some((t) => targetTraits.has(t.type)))
      .sort(byStanding)
      .slice(0, SHORTLIST_PROCESS_LIMIT))
      add(c.lotId, "SHARED_PROCESSING_TRAITS");

  return [...reasons.entries()].map(([lotId, list]) => {
    const c = candidates.find((x) => x.lotId === lotId)!;
    const physical = list.includes("NEAREST_DENSITY") || list.includes("NEAREST_MOISTURE");
    return {
      lotId,
      name: c.name,
      reasons: list,
      // REAL QUANTITIES ONLY. "36 g/L denser, 0.2 pp drier, also washed" — a
      // claim the app can defend. "Closest coffee" is not.
      differences: {
        densityGramsPerLitre:
          target.densityGramsPerLitre != null && c.densityGramsPerLitre != null
            ? c.densityGramsPerLitre - target.densityGramsPerLitre
            : null,
        moisturePct:
          target.moisturePct != null && c.moisturePct != null
            ? Number((c.moisturePct - target.moisturePct).toFixed(2))
            : null,
        sameBaseProcess: c.baseProcess === target.baseProcess,
      },
      mayVoteOnCharge:
        physical && heuristic.votingPolicy.charge.eligible(target.densityGramsPerLitre, c.densityGramsPerLitre),
      mayVoteOnEarlyEnergy:
        physical && heuristic.votingPolicy.earlyEnergy.eligible(target.moisturePct, c.moisturePct),
      band: {
        density: heuristic.votingPolicy.charge.band(c.densityGramsPerLitre),
        moisture: heuristic.votingPolicy.earlyEnergy.band(c.moisturePct),
      },
    };
  });
};
