import { describe, expect, it } from "vitest";
import type { RoastSummary } from "../../../shared/api/contracts";
import { lastPage, pageLine, pageOf } from "../../../shared/lib/paging";
import { filterRoasts, nextSort, sortRoasts, totals, type Filters } from "./log";

const roast = (over: Partial<RoastSummary>): RoastSummary => ({
  id: "r", number: "R-001", roastDate: "2026-12-01", roastedAt: "2026-12-01T10:00:00.000Z", draft: false, lotId: "lot-1", lotTitle: "Inzovu PB", roasterId: "m10", roasterName: "Kaleido M10",
  chargeGrams: 1000, chargeC: 214, roastedGrams: 862, dropTempC: 201, dryEndSeconds: 290, firstCrackSeconds: 520, dropSeconds: 590,
  colour: { bean: 68, ground: 74 }, score: null, cuppedOn: null, tastingNotes: [], verdict: null, notes: "", nextRoast: null, photoId: null, savedAsProfile: false, ...over,
});

const any: Filters = { roasterId: null, lotId: null, grams: null, score: "Any", search: "" };

describe("roast log", () => {
  it("counts totals as a share of the roasts, with a square per 5 %", () => {
    const rows = [roast({ score: 86 }), roast({ score: 84, savedAsProfile: true }), roast({})];
    expect(totals(rows)).toEqual([
      { label: "Roasted", count: 3, pct: 100, squares: 20 },
      { label: "Cupped", count: 2, pct: 67, squares: 13 },
      { label: "85+", count: 1, pct: 33, squares: 7 },
      { label: "Saved as profile", count: 1, pct: 33, squares: 7 },
    ]);
    expect(totals([])[0]).toEqual({ label: "Roasted", count: 0, pct: 0, squares: 0 });
  });

  it("cycles a column's sort and keeps blanks last", () => {
    expect(nextSort(null, "SCA")).toEqual({ column: "SCA", direction: "asc" });
    expect(nextSort({ column: "SCA", direction: "asc" }, "SCA")).toEqual({ column: "SCA", direction: "desc" });
    expect(nextSort({ column: "SCA", direction: "desc" }, "SCA")).toBeNull();
    expect(nextSort({ column: "SCA", direction: "desc" }, "FC")).toEqual({ column: "FC", direction: "asc" });
    const rows = [roast({ id: "a", score: 84 }), roast({ id: "b" }), roast({ id: "c", score: 86 })];
    expect(sortRoasts(rows, { column: "SCA", direction: "desc" }).map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(sortRoasts(rows, { column: "SCA", direction: "asc" }).map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortRoasts(rows, null).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("filters by roaster, lot, batch, score and search", () => {
    const rows = [
      roast({ id: "a", number: "R-044", score: 85, notes: "Air up at first crack" }),
      roast({ id: "b", number: "R-045", lotId: "lot-2", lotTitle: "Sumatra WH", chargeGrams: 800 }),
      roast({ id: "c", number: "R-046", roasterId: "s7x", planName: "V4.3" }),
    ];
    const loose = roast({ id: "d", number: "R-047", roasterId: null });
    expect(filterRoasts([...rows, loose], { ...any, roasterId: "m10" }).map((r) => r.id)).toEqual(["a", "b", "d"]);
    const ids = (f: Partial<Filters>) => filterRoasts(rows, { ...any, ...f }).map((r) => r.id);
    expect(ids({ roasterId: "m10" })).toEqual(["a", "b"]);
    expect(ids({ lotId: "lot-2" })).toEqual(["b"]);
    expect(ids({ grams: 1000 })).toEqual(["a", "c"]);
    expect(ids({ score: "85+" })).toEqual(["a"]);
    expect(ids({ score: "Not cupped" })).toEqual(["b", "c"]);
    expect(ids({ search: "sumatra" })).toEqual(["b"]);
    expect(ids({ search: "first crack" })).toEqual(["a"]);
    expect(ids({ search: "r-046" })).toEqual(["c"]);
    expect(ids({ search: "v4.3" })).toEqual(["c"]);
  });

  it("pages 100 at a time", () => {
    expect(pageLine(0, 47)).toBe("1–47 of 47");
    expect(pageLine(1, 230)).toBe("101–200 of 230");
    expect(pageLine(2, 230)).toBe("201–230 of 230");
    expect(pageLine(0, 0)).toBe("0 of 0");
    expect(lastPage(230)).toBe(2);
    expect(lastPage(0)).toBe(0);
    expect(pageOf([1, 2, 3, 4, 5], 1, 2)).toEqual([3, 4]);
  });
});
