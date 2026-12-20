import type { RoastSummary } from "../../../shared/api/contracts";

export interface Moment { key: "CHARGE" | "TP" | "DRY_END" | "FC" | "DROP"; label: string; seconds: number; c: number | null }

type Field = keyof RoastSummary & string;
const MOMENTS: readonly [Moment["key"], string, Field | null, Field][] = [
  ["CHARGE", "Charge", null, "chargeC"],
  ["TP", "Turning point", "turningPointSeconds", "turningPointTempC"],
  ["DRY_END", "Dry end", "dryEndSeconds", "dryEndTempC"],
  ["FC", "First crack", "firstCrackSeconds", "firstCrackTempC"],
  ["DROP", "Drop", "dropSeconds", "dropTempC"],
];
const numberAt = (roast: RoastSummary, field: Field) => {
  const value = roast[field];
  return typeof value === "number" ? value : null;
};
/** A number recorded on a finished roast and marked Exact. */
const exact = (roast: RoastSummary, field: Field) =>
  !roast.draft && roast.realCompleted === true && roast.evidence?.states[field] === "CONFIRMED";

/**
 * Charge, turning point, dry end, first crack and drop, in that order: the ones with a time.
 * For the chart, `exactOnly` keeps only Exact numbers, and a moment earlier than the one
 * before it is left out so no line goes back in time.
 */
export const momentsOf = (roast: RoastSummary, exactOnly = false): Moment[] => {
  let last = -1;
  return MOMENTS.flatMap(([key, label, timeField, btField]) => {
    const seconds = timeField === null ? 0 : numberAt(roast, timeField);
    if (seconds === null) return [];
    if (exactOnly && ((timeField !== null && !exact(roast, timeField)) || (timeField === null && !exact(roast, btField)))) return [];
    if (exactOnly && seconds <= last) return [];
    last = seconds;
    const c = numberAt(roast, btField);
    return [{ key, label, seconds, c: c !== null && (!exactOnly || exact(roast, btField)) ? c : null }];
  });
};

/** A line needs an Exact BT at charge and at two more moments. */
export const chartable = (roast: RoastSummary) => {
  const placed = momentsOf(roast, true).filter((m) => m.c !== null);
  return placed.some((m) => m.key === "CHARGE") && placed.length >= 3;
};

export const profileOf = (roast: RoastSummary): string | null => roast.planName ?? roast.profileName ?? null;

export interface CompareFilters { roasterId: string | null; lotId: string | null; grams: number | null; query: string }

export const filterCompare = (roasts: readonly RoastSummary[], filters: CompareFilters) => {
  const needle = filters.query.trim().toLowerCase();
  return roasts.filter((roast) =>
    (filters.roasterId === null || roast.roasterId === filters.roasterId)
    && (filters.lotId === null || roast.lotId === filters.lotId)
    && (filters.grams === null || roast.chargeGrams === filters.grams)
    && (needle === "" || [roast.number, profileOf(roast) ?? ""].some((text) => text.toLowerCase().includes(needle))));
};

/** Phase lengths, or null with no first crack. Development is a share of the whole roast. With `exactOnly`, from Exact times only. */
export const phasesOf = (roast: RoastSummary, exactOnly = false): { dryEnd: number | null; firstCrack: number; drop: number; developmentPct: number } | null => {
  if (exactOnly) {
    const at = (key: Moment["key"]) => momentsOf(roast, true).find((m) => m.key === key)?.seconds ?? null;
    return phasesOf({ ...roast, dryEndSeconds: at("DRY_END"), firstCrackSeconds: at("FC"), dropSeconds: at("DROP") });
  }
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
  const rough = MOMENTS.flatMap(([, name, timeField, btField]) => [
    ...(timeField !== null && numberAt(roast, timeField) !== null && !exact(roast, timeField) ? [`${name} time not Exact`] : []),
    ...(numberAt(roast, btField) !== null && !exact(roast, btField) ? [`${name} BT not Exact`] : []),
  ]);
  return [
    ...(roast.chargeC == null ? ["Charge BT"] : []),
    ...pairs.flatMap(([name, seconds, c]) =>
      seconds == null && c == null ? [name] : seconds == null ? [`${name} time`] : c == null ? [`${name} BT`] : []),
    ...(roast.roastedGrams == null && !roast.weightNotTaken ? ["Roasted weight"] : []),
    ...rough,
  ];
};
