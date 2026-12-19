import { exactGaps } from "../../../entities/run-sheet/trial";
import { nextSort as nextTableSort, sortRows, type Sort as TableSort } from "../../../shared/lib/table-sort";
import type { Lot, RoastSummary } from "../../../shared/api/contracts";
import { dtrFraction, filledSquares, restDays } from "../../../entities/roast-log/maths";


export interface Total {
  label: string;
  count: number;
  /** Whole percent of the roasts shown. */
  pct: number;
  squares: number;
}

/** Roasted, Cupped, 85+ and Saved as profile, each as a share of the roasts. */
export const totals = (roasts: readonly RoastSummary[]): Total[] => {
  const of = (label: string, count: number): Total => {
    const pct = roasts.length === 0 ? 0 : Math.round((count / roasts.length) * 100);
    return { label, count, pct, squares: filledSquares(pct) };
  };
  return [
    of("Roasted", roasts.length),
    of("Cupped", roasts.filter((r) => r.score !== null).length),
    of("85+", roasts.filter((r) => r.score !== null && r.score >= 85).length),
    of("Saved as profile", roasts.filter((r) => r.savedAsProfile).length),
  ];
};

export const COLUMNS = ["Roast", "Date", "Lot", "Batch", "FC", "Drop", "DTR", "SCA", "Rested"] as const;
export type Column = (typeof COLUMNS)[number];
export type Sort = TableSort<Column>;
export const nextSort = (sort: Sort, column: Column): Sort => nextTableSort(sort, column);

const valueOf = (roast: RoastSummary, column: Column): string | number | null => {
  switch (column) {
    case "Roast": return Number(roast.number.replace(/\D/g, ""));
    case "Date": return `${roast.roastDate} ${roast.number}`;
    case "Lot": return roast.lotTitle.toLowerCase();
    case "Batch": return roast.chargeGrams;
    case "FC": return roast.firstCrackSeconds;
    case "Drop": return roast.dropSeconds;
    case "DTR": return dtrFraction(roast.firstCrackSeconds, roast.dropSeconds);
    case "SCA": return roast.score;
    case "Rested": return restDays(roast.roastDate, roast.cuppedOn);
  }
};

/** Sorted by the column; blanks always go last. With no sort, the newest roast comes first. */
export const sortRoasts = (roasts: readonly RoastSummary[], sort: Sort): RoastSummary[] => sortRows(roasts, sort, valueOf);

export const SCORE_FILTERS = ["Any", "85+", "Cupped", "Not cupped"] as const;
export const EXACT_FILTERS = ["Any", "Complete", "Missing some"] as const;
export type ExactFilter = (typeof EXACT_FILTERS)[number];
export type ScoreFilter = (typeof SCORE_FILTERS)[number];

export interface Filters {
  roasterId: string | null;
  lotId: string | null;
  grams: number | null;
  score: ScoreFilter;
  search: string;
  /** Whether a roast has every number it is compared on marked Exact. */
  exact?: ExactFilter;
}

const scoreMatches = (score: number | null, filter: ScoreFilter) =>
  filter === "Any" || (filter === "85+" ? score !== null && score >= 85 : filter === "Cupped" ? score !== null : score === null);

/** The roasts that pass every filter. Search looks at the lot, the notes, the roast number and the profile name. */
export const filterRoasts = (roasts: readonly RoastSummary[], filters: Filters, lots: readonly Lot[] = []): RoastSummary[] => {
  const needle = filters.search.trim().toLowerCase();
  const lotName = new Map(lots.map((lot) => [lot.id, lot.name]));
  return roasts.filter((roast) =>
    // A roast logged without a roaster shows under every roaster rather than none.
    (filters.roasterId === null || roast.roasterId === null || roast.roasterId === filters.roasterId)
    && (filters.lotId === null || roast.lotId === filters.lotId)
    && (filters.grams === null || roast.chargeGrams === filters.grams)
    && scoreMatches(roast.score, filters.score)
    && (filters.exact === undefined || filters.exact === "Any" || (exactGaps(roast).length === 0) === (filters.exact === "Complete"))
    && (needle === ""
      || [roast.number, roast.lotTitle, lotName.get(roast.lotId) ?? "", roast.notes, roast.nextRoast ?? "", roast.planName ?? "", roast.profileName ?? ""].some((text) => text.toLowerCase().includes(needle))),
  );
};
