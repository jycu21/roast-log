import type { RoastSummary, RoastVerdict } from "../../../shared/api/contracts";
import { restDays } from "../../../entities/roast-log/maths";
import { luminance } from "./cupping-form";
import { sortRows, type Sort } from "../../../shared/lib/table-sort";

/** Days of rest: to the cupping once cupped, to today before. */
export const restedDays = (roast: Pick<RoastSummary, "roastDate" | "cuppedOn">, today: string): number | null =>
  restDays(roast.roastDate, roast.cuppedOn ?? today);

const newestFirst = (a: RoastSummary, b: RoastSummary) =>
  b.roastDate.localeCompare(a.roastDate) || Number(b.number.replace(/\D/g, "")) - Number(a.number.replace(/\D/g, ""));

/** Recorded roasts waiting to be cupped (excluding skipped ones), newest roast first. */
export const notCupped = (roasts: readonly RoastSummary[]): RoastSummary[] =>
  roasts.filter((roast) => roast.cuppedOn === null && roast.skipCupping !== true).sort(newestFirst);

/** Recorded roasts intentionally hidden from the cupping queue, newest roast first. */
export const skippedCupping = (roasts: readonly RoastSummary[]): RoastSummary[] =>
  roasts.filter((roast) => roast.cuppedOn === null && roast.skipCupping === true).sort(newestFirst);

export const cupped = (roasts: readonly RoastSummary[]): RoastSummary[] =>
  roasts.filter((roast) => roast.cuppedOn !== null).sort(newestFirst);

/** Template: {cupped} cupped · {waiting} not cupped yet [· {skipped} skipped] */
export const cuppingLabel = (roasts: readonly RoastSummary[]): string => {
  const done = cupped(roasts).length;
  const waiting = notCupped(roasts).length;
  const skipped = skippedCupping(roasts).length;
  const tail = skipped === 0 ? "" : ` · ${skipped} skipped`;
  return done === 0
    ? (skipped === 0 ? "No cuppings yet" : `No cuppings yet${tail}`)
    : `${done} cupped · ${waiting} not cupped yet${tail}`;
};

export const VERDICTS: readonly (readonly [RoastVerdict, string])[] = [
  ["ULTRA_LIGHT", "Ultra light"], ["LIGHT", "Light"], ["MEDIUM", "Medium"], ["MEDIUM_DARK", "Medium dark"], ["DARK", "Dark"], ["TOO_DARK", "Too dark"],
];
export const verdictText = (verdict: RoastVerdict | null): string => VERDICTS.find(([v]) => v === verdict)?.[1] ?? "—";

export const SCORE_BANDS = ["Any", "86 and up", "84 to 86", "Under 84"] as const;
export type ScoreBand = (typeof SCORE_BANDS)[number];

const inBand = (score: number | null, band: ScoreBand) =>
  band === "Any" || (score !== null && (band === "86 and up" ? score >= 86 : band === "84 to 86" ? score >= 84 && score < 86 : score < 84));

export interface CuppedFilters {
  lotId: string | null;
  score: ScoreBand;
  verdict: RoastVerdict | null;
  search: string;
}

/** Search looks at the roast number, the lot and the tasting notes. */
export const filterCupped = (roasts: readonly RoastSummary[], filters: CuppedFilters): RoastSummary[] => {
  const needle = filters.search.trim().toLowerCase();
  return roasts.filter((roast) =>
    (filters.lotId === null || roast.lotId === filters.lotId)
    && inBand(roast.score, filters.score)
    && (filters.verdict === null || roast.verdict === filters.verdict)
    && (needle === "" || [roast.number, roast.lotTitle, ...roast.tastingNotes.map((note) => note.word)].some((text) => text.toLowerCase().includes(needle))),
  );
};

export const COLUMNS = ["Cupped", "Roast", "Lot", "Rested", "SCA", "Tasting notes", "Roast level"] as const;
export type Column = (typeof COLUMNS)[number];
export const SORTABLE: readonly Column[] = ["Cupped", "Roast", "Lot", "Rested", "SCA", "Roast level"];

const valueOf = (roast: RoastSummary, column: Column) => {
  switch (column) {
    case "Cupped": return `${roast.cuppedOn ?? ""} ${roast.roastDate} ${roast.number}`;
    case "Roast": return Number(roast.number.replace(/\D/g, ""));
    case "Lot": return roast.lotTitle.toLowerCase();
    case "Rested": return restDays(roast.roastDate, roast.cuppedOn);
    case "SCA": return roast.score;
    case "Tasting notes": return roast.tastingNotes.map((note) => note.word.toLowerCase()).join(" ");
    case "Roast level": return roast.verdict === null ? null : VERDICTS.findIndex(([v]) => v === roast.verdict);
  }
};

/** With no sort: the newest cupping first. */
export const sortCupped = (roasts: readonly RoastSummary[], sort: Sort<Column>): RoastSummary[] =>
  sortRows(roasts, sort ?? { column: "Cupped", direction: "desc" }, valueOf);

/** A dot this pale needs an outline to show on the chip. */
export const needsOutline = (hex: string): boolean => luminance(hex) > 0.7;
