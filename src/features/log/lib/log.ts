import type { Lot, RoastSummary } from "../../../shared/api/contracts";
import { dtr, filledSquares, restDays } from "../../../entities/roast-log/maths";

export const PAGE_SIZE = 100;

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
export type Sort = { column: Column; direction: "asc" | "desc" } | null;

/** Each click on a header goes default → ascending → descending → default. */
export const nextSort = (sort: Sort, column: Column): Sort => {
  if (sort === null || sort.column !== column) return { column, direction: "asc" };
  return sort.direction === "asc" ? { column, direction: "desc" } : null;
};

const valueOf = (roast: RoastSummary, column: Column): string | number | null => {
  switch (column) {
    case "Roast": return Number(roast.number.replace(/\D/g, ""));
    case "Date": return `${roast.roastDate} ${roast.number}`;
    case "Lot": return roast.lotTitle.toLowerCase();
    case "Batch": return roast.chargeGrams;
    case "FC": return roast.firstCrackSeconds;
    case "Drop": return roast.dropSeconds;
    case "DTR": return dtr(roast.firstCrackSeconds, roast.dropSeconds);
    case "SCA": return roast.score;
    case "Rested": return restDays(roast.roastDate, roast.cuppedOn);
  }
};

/** Sorted by the column; blanks always go last. With no sort, the newest roast comes first. */
export const sortRoasts = (roasts: readonly RoastSummary[], sort: Sort): RoastSummary[] => {
  if (sort === null) return [...roasts];
  const sign = sort.direction === "asc" ? 1 : -1;
  return [...roasts].sort((a, b) => {
    const x = valueOf(a, sort.column);
    const y = valueOf(b, sort.column);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * sign;
  });
};

export const SCORE_FILTERS = ["Any", "85+", "Cupped", "Not cupped"] as const;
export type ScoreFilter = (typeof SCORE_FILTERS)[number];

export interface Filters {
  roasterId: string | null;
  lotId: string | null;
  grams: number | null;
  score: ScoreFilter;
  search: string;
}

const scoreMatches = (score: number | null, filter: ScoreFilter) =>
  filter === "Any" || (filter === "85+" ? score !== null && score >= 85 : filter === "Cupped" ? score !== null : score === null);

/** The roasts that pass every filter. Search looks at the lot, the notes and the roast number. */
export const filterRoasts = (roasts: readonly RoastSummary[], filters: Filters, lots: readonly Lot[] = []): RoastSummary[] => {
  const needle = filters.search.trim().toLowerCase();
  const lotName = new Map(lots.map((lot) => [lot.id, lot.name]));
  return roasts.filter((roast) =>
    // A roast logged without a roaster shows under every roaster rather than none.
    (filters.roasterId === null || roast.roasterId === null || roast.roasterId === filters.roasterId)
    && (filters.lotId === null || roast.lotId === filters.lotId)
    && (filters.grams === null || roast.chargeGrams === filters.grams)
    && scoreMatches(roast.score, filters.score)
    && (needle === ""
      || [roast.number, roast.lotTitle, lotName.get(roast.lotId) ?? "", roast.notes, roast.nextRoast ?? ""].some((text) => text.toLowerCase().includes(needle))),
  );
};

/** Template: {first}–{last} of {total} */
export const pageLine = (page: number, total: number, size = PAGE_SIZE): string =>
  total === 0 ? "0 of 0" : `${page * size + 1}–${Math.min(total, (page + 1) * size)} of ${total}`;

export const pageOf = <T,>(rows: readonly T[], page: number, size = PAGE_SIZE): T[] => rows.slice(page * size, (page + 1) * size);

export const lastPage = (total: number, size = PAGE_SIZE): number => Math.max(0, Math.ceil(total / size) - 1);
