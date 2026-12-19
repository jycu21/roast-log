import type { RoastSummary } from "../../../shared/api/contracts";

export interface Moment { key: "CHARGE" | "TP" | "DRY_END" | "FC" | "DROP"; label: string; seconds: number; c: number | null }

/** Charge, turning point, dry end, first crack and drop, in that order: the ones with a time. */
export const momentsOf = (roast: RoastSummary): Moment[] => {
  const all: [Moment["key"], string, number | null | undefined, number | null | undefined][] = [
    ["CHARGE", "Charge", 0, roast.chargeC],
    ["TP", "Turning point", roast.turningPointSeconds, roast.turningPointTempC],
    ["DRY_END", "Dry end", roast.dryEndSeconds, roast.dryEndTempC],
    ["FC", "First crack", roast.firstCrackSeconds, roast.firstCrackTempC],
    ["DROP", "Drop", roast.dropSeconds, roast.dropTempC],
  ];
  return all.flatMap(([key, label, seconds, c]) => (seconds == null ? [] : [{ key, label, seconds, c: c ?? null }]));
};

/** A line needs the BT at charge and at two more moments. */
export const chartable = (roast: RoastSummary) => {
  const placed = momentsOf(roast).filter((m) => m.c !== null);
  return placed.some((m) => m.key === "CHARGE") && placed.length >= 3;
};

export const profileOf = (roast: RoastSummary): string | null => roast.planName ?? roast.profileName ?? null;

export interface CompareFilters { lotId: string | null; grams: number | null; query: string }

export const filterCompare = (roasts: readonly RoastSummary[], filters: CompareFilters) => {
  const needle = filters.query.trim().toLowerCase();
  return roasts.filter((roast) =>
    (filters.lotId === null || roast.lotId === filters.lotId)
    && (filters.grams === null || roast.chargeGrams === filters.grams)
    && (needle === "" || [roast.number, profileOf(roast) ?? ""].some((text) => text.toLowerCase().includes(needle))));
};

/** Phase lengths, or null with no first crack. Development is a share of the whole roast. */
export const phasesOf = (roast: RoastSummary) => {
  const { firstCrackSeconds: firstCrack, dropSeconds: drop } = roast;
  if (firstCrack == null || drop == null || drop <= firstCrack) return null;
  const dryEnd = roast.dryEndSeconds != null && roast.dryEndSeconds < firstCrack ? roast.dryEndSeconds : null;
  return { dryEnd, firstCrack, drop, developmentPct: Math.round((1000 * (drop - firstCrack)) / drop) / 10 };
};

/** What a roast still lacks to be compared: each moment's time and BT, and the roasted weight. */
export const missingOf = (roast: RoastSummary): string[] => {
  const pairs: [string, number | null | undefined, number | null | undefined][] = [
    ["Turning point", roast.turningPointSeconds, roast.turningPointTempC],
    ["Dry end", roast.dryEndSeconds, roast.dryEndTempC],
    ["First crack", roast.firstCrackSeconds, roast.firstCrackTempC],
    ["Drop", roast.dropSeconds, roast.dropTempC],
  ];
  return [
    ...(roast.chargeC == null ? ["Charge BT"] : []),
    ...pairs.flatMap(([name, seconds, c]) =>
      seconds == null && c == null ? [name] : seconds == null ? [`${name} time`] : c == null ? [`${name} BT`] : []),
    ...(roast.roastedGrams == null && !roast.weightNotTaken ? ["Roasted weight"] : []),
  ];
};
