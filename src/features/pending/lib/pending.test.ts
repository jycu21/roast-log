import { describe, expect, it } from "vitest";
import type { Lot, Plan } from "../../../shared/api/contracts";
import { byDay, finishOrder, nextRoastNumber, nthToday, parseGrams, pendingLine, planOptions, quickLots, startingGrams } from "./pending";

const lot = (id: string, stockGrams: number | null) => ({ id, name: id, stockGrams }) as Lot;
const plan = (lotId: string, roasterId = "m10", grams = 1000) =>
  ({ id: `plan-${lotId}`, lotId, roasterId, grams, roastId: null }) as Plan;

describe("quick record lots", () => {
  it("puts the lot with a plan first, then the most recently roasted, and leaves out used-up lots", () => {
    const lots = [lot("a", 5000), lot("b", 3400), lot("c", null), lot("gone", 0)];
    const roasts = [{ lotId: "c", roastedAt: "2026-12-10T10:00:00Z" }, { lotId: "a", roastedAt: "2026-12-01T10:00:00Z" }];
    const order = quickLots(lots, [plan("b")], roasts, "m10");
    expect(order.map((q) => q.lot.id)).toEqual(["b", "c", "a"]);
    expect(order[0]!.plan?.id).toBe("plan-b");
  });

  it("only shows ID suffixes for matching quick record labels", () => {
    const a = { ...plan("a"), id: "plan-a1b2c3", plannedFor: "2026-12-14", revision: 2,
      sheet: { version: 2, slotId: null, objective: { key: "filter", label: "Filter" },
        notes: "", maxDropC: null, experimental: true, configRevision: 0 } } satisfies Plan;
    const b = { ...a, id: "plan-b2c3d4", plannedFor: "2025-12-14" };
    const c = { ...a, id: "plan-c3d4e5", sheet: { ...a.sheet, experimental: false } };
    expect(planOptions([a, b, c]).map(p => p.label)).toEqual([
      "Filter · 1000 g · 14 Dec · v2 · Test · a1b2c3",
      "Filter · 1000 g · 14 Dec · v2 · Test · b2c3d4",
      "Filter · 1000 g · 14 Dec · v2",
    ]);
  });

  it("ignores a plan for another roaster", () => {
    expect(quickLots([lot("a", 1000)], [plan("a", "s7x")], [], "m10")[0]!.plan).toBeNull();
  });

  it("starts from the plan's batch size, else the largest size", () => {
    expect(startingGrams([500, 800, 1000], plan("a", "m10", 800))).toBe(800);
    expect(startingGrams([500, 833.33, 1000], null)).toBe(1000);
    expect(startingGrams([], null)).toBeNull();
  });
});

describe("pending batches", () => {
  it("writes the label line", () => {
    const weighed = { draft: true, roastedGrams: 700, weightNotTaken: false };
    const cooling = { draft: true, roastedGrams: null, weightNotTaken: false };
    expect(pendingLine([weighed, cooling, cooling], "2026-12-12")).toBe("12 Dec · 3 roasts · 2 need roasted weight");
    expect(pendingLine([cooling], null)).toBe("1 roast · 1 needs roasted weight");
    expect(pendingLine([weighed, { ...cooling, weightNotTaken: true }], null)).toBe("2 roasts · none need roasted weight");
  });

  it("groups drafts by day, newest first, and finishes them in roast order", () => {
    const roasts = [
      { id: "1", roastDate: "2026-12-11", roastedAt: "2026-12-11T10:14:00+08:00" },
      { id: "3", roastDate: "2026-12-12", roastedAt: "2026-12-12T10:42:00+08:00" },
      { id: "2", roastDate: "2026-12-12", roastedAt: "2026-12-12T10:31:00+08:00" },
    ];
    expect(byDay(roasts).map((g) => [g.day, g.roasts.map((r) => r.id)])).toEqual([
      ["2026-12-12", ["3", "2"]],
      ["2026-12-11", ["1"]],
    ]);
    expect(finishOrder(roasts).map((r) => r.id)).toEqual(["1", "2", "3"]);
  });

  it("counts the roast of the day", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(nthToday)).toEqual([
      "1st roast today", "2nd roast today", "3rd roast today", "4th roast today",
      "11th roast today", "12th roast today", "13th roast today", "21st roast today", "22nd roast today",
    ]);
  });
});

describe("numbers and weights", () => {
  it("numbers the next roast after the highest", () => {
    expect(nextRoastNumber([{ number: "R-047" }, { number: "R-003" }])).toBe("R-048");
    expect(nextRoastNumber([])).toBe("R-001");
  });

  it("reads a green weight to two decimals", () => {
    expect(parseGrams("833.33")).toBe(833.33);
    expect(parseGrams(" 1000 ")).toBe(1000);
    expect(parseGrams("833.333")).toBeNull();
    expect(parseGrams("0")).toBeNull();
    expect(parseGrams("")).toBeNull();
    expect(parseGrams("abc")).toBeNull();
  });
});
