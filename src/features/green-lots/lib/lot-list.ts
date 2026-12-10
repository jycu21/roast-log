import type { Lot, RoastSummary } from "../../../shared/api/contracts";
import { lotTitle } from "../../../entities/roast-log/display";
import { sortRows, type Sort } from "../../../shared/lib/table-sort";

export const STOCK_SQUARES = 10;

/** What the Stock column says about a lot. */
export type Stock =
  | { kind: "untracked" }
  | { kind: "used" }
  | { kind: "left"; leftGrams: number; receivedGrams: number; filled: number };

export const stockOf = (lot: Pick<Lot, "receivedGrams" | "stockGrams">): Stock => {
  if (lot.receivedGrams === null || lot.stockGrams === null) return { kind: "untracked" };
  if (lot.stockGrams <= 0) return { kind: "used" };
  const share = lot.receivedGrams === 0 ? 0 : lot.stockGrams / lot.receivedGrams;
  return {
    kind: "left",
    leftGrams: lot.stockGrams,
    receivedGrams: lot.receivedGrams,
    filled: Math.max(0, Math.min(STOCK_SQUARES, Math.round(share * STOCK_SQUARES))),
  };
};

const kg = (grams: number) => (grams / 1000).toFixed(1);

/** Template: {left} of {received} kg */
export const stockText = (stock: Stock): string =>
  stock.kind === "untracked" ? "Not tracked" : stock.kind === "used" ? "Used up" : `${kg(stock.leftGrams)} of ${kg(stock.receivedGrams)} kg`;

export interface LotRow {
  lot: Lot;
  stock: Stock;
  roasts: number;
  bestScore: number | null;
  /** yyyy-mm-dd, or null when never roasted. */
  lastRoasted: string | null;
}

export const lotRows = (lots: readonly Lot[], roasts: readonly RoastSummary[]): LotRow[] =>
  lots.map((lot) => {
    const own = roasts.filter((roast) => roast.lotId === lot.id);
    const scores = own.flatMap((roast) => (roast.score === null ? [] : [roast.score]));
    return {
      lot,
      stock: stockOf(lot),
      roasts: own.length,
      bestScore: scores.length === 0 ? null : Math.max(...scores),
      lastRoasted: own.reduce<string | null>((last, roast) => (last === null || roast.roastDate > last ? roast.roastDate : last), null),
    };
  });

export const TABS = ["In stock", "Used up", "All"] as const;
export type Tab = (typeof TABS)[number];

/** In stock counts lots with stock left and lots whose weight is not tracked. */
export const inTab = (row: LotRow, tab: Tab): boolean =>
  tab === "All" || (tab === "Used up" ? row.stock.kind === "used" : row.stock.kind !== "used");

/** Lot name, origin and process, ignoring case. */
export const matches = (row: LotRow, query: string): boolean => {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  const { lot } = row;
  return [lot.name, lotTitle(lot), lot.origin ?? "", lot.process ?? ""].some((text) => text.toLowerCase().includes(needle));
};

export const COLUMNS = ["Lot", "Crop year", "Stock", "Roasts", "Best SCA", "Last roasted"] as const;
export type Column = (typeof COLUMNS)[number];

const valueOf = (row: LotRow, column: Column) => {
  switch (column) {
    case "Lot": return lotTitle(row.lot).toLowerCase();
    case "Crop year": return row.lot.cropYear;
    case "Stock": return row.stock.kind === "left" ? row.stock.leftGrams : row.stock.kind === "used" ? 0 : null;
    case "Roasts": return row.roasts;
    case "Best SCA": return row.bestScore;
    case "Last roasted": return row.lastRoasted;
  }
};

/** With no sort: last roasted first, never-roasted lots last. */
export const sortLots = (rows: readonly LotRow[], sort: Sort<Column>): LotRow[] =>
  sortRows(rows, sort ?? { column: "Last roasted", direction: "desc" }, valueOf);

/** Grams left across lots whose weight is tracked. */
export const trackedStockGrams = (rows: readonly LotRow[]): number =>
  rows.reduce((sum, row) => sum + (row.stock.kind === "left" ? row.stock.leftGrams : 0), 0);

export const lotCount = (n: number): string => `${n} ${n === 1 ? "lot" : "lots"}`;

/** Template: {n} lots · {kg} kg tracked in stock */
export const lotsLabel = (rows: readonly LotRow[]): string =>
  `${lotCount(rows.length)} · ${kg(trackedStockGrams(rows))} kg tracked in stock`;

/** What an empty table says. */
export const noneText = (query: string, tab: Tab): string =>
  query.trim() !== "" ? `No lots match “${query.trim()}”.` : tab === "Used up" ? "No used-up lots." : "No lots in stock.";
