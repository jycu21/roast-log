import { describe, expect, it } from "vitest";
import type { Lot, RoastSummary } from "../../../shared/api/contracts";
import { inTab, lotRows, lotsLabel, matches, noneText, sortLots, stockOf, stockText } from "./lot-list";

const lot = (id: string, over: Partial<Lot> = {}) =>
  ({ id, name: id, shortName: null, origin: "Rwanda", process: "Washed", cropYear: "2025", receivedGrams: 10000, stockGrams: 5000, ...over }) as Lot;
const roast = (lotId: string, roastDate: string, score: number | null = null) => ({ lotId, roastDate, score }) as RoastSummary;

describe("stockOf", () => {
  it("fills squares by the share left, rounded", () => {
    expect(stockOf({ receivedGrams: 10000, stockGrams: 5000 })).toEqual({ kind: "left", leftGrams: 5000, receivedGrams: 10000, filled: 5 });
    expect(stockOf({ receivedGrams: 6000, stockGrams: 1400 })).toMatchObject({ filled: 2 });
    expect(stockOf({ receivedGrams: 10000, stockGrams: 30 })).toMatchObject({ kind: "left", filled: 0 });
  });

  it("says used up at zero or below, and not tracked without a weight", () => {
    expect(stockOf({ receivedGrams: 6000, stockGrams: 0 })).toEqual({ kind: "used" });
    expect(stockOf({ receivedGrams: 6000, stockGrams: -200 })).toEqual({ kind: "used" });
    expect(stockOf({ receivedGrams: null, stockGrams: null })).toEqual({ kind: "untracked" });
  });

  it("writes the stock to one decimal of a kilo", () => {
    expect(stockText(stockOf({ receivedGrams: 10000, stockGrams: 5000 }))).toBe("5.0 of 10.0 kg");
    expect(stockText({ kind: "used" })).toBe("Used up");
    expect(stockText({ kind: "untracked" })).toBe("Not tracked");
  });
});

describe("the lots table", () => {
  const rows = lotRows(
    [lot("Inzovu PB"), lot("Kiambu", { origin: "Kenya", stockGrams: 0 }), lot("Cerrado", { origin: "Brazil", process: "Natural", receivedGrams: null, stockGrams: null }), lot("Guji", { origin: "Ethiopia" })],
    [roast("Inzovu PB", "2026-12-08", 85), roast("Inzovu PB", "2026-11-01", 86.25), roast("Kiambu", "2026-10-14"), roast("Guji", "2026-12-02", 84)],
  );
  const names = (list: typeof rows) => list.map((row) => row.lot.name);

  it("counts roasts and finds the best score and the last roast", () => {
    expect(rows[0]).toMatchObject({ roasts: 2, bestScore: 86.25, lastRoasted: "2026-12-08" });
    expect(rows[2]).toMatchObject({ roasts: 0, bestScore: null, lastRoasted: null });
  });

  it("keeps untracked lots in stock and used-up lots out", () => {
    expect(names(rows.filter((row) => inTab(row, "In stock")))).toEqual(["Inzovu PB", "Cerrado", "Guji"]);
    expect(names(rows.filter((row) => inTab(row, "Used up")))).toEqual(["Kiambu"]);
    expect(rows.filter((row) => inTab(row, "All"))).toHaveLength(4);
  });

  it("searches name, origin and process, ignoring case", () => {
    expect(names(rows.filter((row) => matches(row, "  NATURAL ")))).toEqual(["Cerrado"]);
    expect(names(rows.filter((row) => matches(row, "kenya")))).toEqual(["Kiambu"]);
  });

  it("puts the last roasted first and never-roasted lots last by default", () => {
    expect(names(sortLots(rows, null))).toEqual(["Inzovu PB", "Guji", "Kiambu", "Cerrado"]);
    expect(names(sortLots(rows, { column: "Roasts", direction: "asc" }))).toEqual(["Cerrado", "Kiambu", "Guji", "Inzovu PB"]);
    expect(names(sortLots(rows, { column: "Best SCA", direction: "desc" }))).toEqual(["Inzovu PB", "Guji", "Kiambu", "Cerrado"]);
  });

  it("totals only tracked stock", () => {
    expect(lotsLabel(rows)).toBe("4 lots · 10.0 kg tracked in stock");
    expect(lotsLabel(rows.slice(0, 1))).toBe("1 lot · 5.0 kg tracked in stock");
  });

  it("explains an empty table", () => {
    expect(noneText(" guji ", "In stock")).toBe("No lots match “guji”.");
    expect(noneText("", "Used up")).toBe("No used-up lots.");
    expect(noneText("", "In stock")).toBe("No lots in stock.");
  });
});
