import { describe, expect, it } from "vitest";
import type { RoastSummary } from "../../../shared/api/contracts";
import { chartable, filterCompare, missingOf, momentsOf, phasesOf, profileOf } from "./compare";

const EXACT = ["chargeC", "turningPointSeconds", "turningPointTempC", "dryEndSeconds", "dryEndTempC", "firstCrackSeconds", "firstCrackTempC", "dropSeconds", "dropTempC"];

const roast = (fields: Partial<RoastSummary>): RoastSummary => ({
  id: "r", number: "R-007", roastDate: "2026-12-12", roastedAt: "2026-12-12T10:00:00Z", draft: false,
  lotId: "eth", lotTitle: "Ethiopia Kayon", roasterId: "m10", roasterName: "Kaleido M10",
  chargeGrams: 833, chargeC: 202, roastedGrams: 740, dropTempC: 207, dryEndSeconds: 267, firstCrackSeconds: 490, dropSeconds: 551,
  turningPointSeconds: 64, turningPointTempC: 96, dryEndTempC: 165, firstCrackTempC: 201,
  colour: { bean: null, ground: null }, score: null, cuppedOn: null, tastingNotes: [], verdict: null,
  notes: "", nextRoast: null, photoId: null, savedAsProfile: false, realCompleted: true,
  evidence: { version: 1, mode: "UNKNOWN", observations: [], states: Object.fromEntries(EXACT.map((k) => [k, "CONFIRMED"])) } as never,
  ...fields,
});
const roughOn = (...keys: string[]) =>
  ({ version: 1, mode: "UNKNOWN", observations: [], states: Object.fromEntries(EXACT.map((k) => [k, keys.includes(k) ? "ESTIMATED" : "CONFIRMED"])) }) as never;

describe("comparing roasts", () => {
  it("lists a roast's moments in order, with charge at 0:00", () => {
    expect(momentsOf(roast({})).map((m) => [m.label, m.seconds, m.c])).toEqual([
      ["Charge", 0, 202], ["Turning point", 64, 96], ["Dry end", 267, 165], ["First crack", 490, 201], ["Drop", 551, 207],
    ]);
    expect(momentsOf(roast({ dryEndSeconds: null, turningPointTempC: null })).map((m) => [m.label, m.c]))
      .toEqual([["Charge", 202], ["Turning point", null], ["First crack", 201], ["Drop", 207]]);
  });

  it("charts only Exact numbers, and never goes back in time", () => {
    const chart = (r: RoastSummary) => momentsOf(r, true).map((m) => [m.label, m.seconds, m.c]);
    expect(chart(roast({ evidence: roughOn("dryEndSeconds", "firstCrackTempC") }))).toEqual([
      ["Charge", 0, 202], ["Turning point", 64, 96], ["First crack", 490, null], ["Drop", 551, 207],
    ]);
    expect(chart(roast({ realCompleted: false }))).toEqual([]);
    expect(chart(roast({ dryEndSeconds: 500 })).map(([label]) => label)).toEqual(["Charge", "Turning point", "Dry end", "Drop"]);
    expect(momentsOf(roast({ evidence: roughOn("dryEndSeconds") })).map((m) => m.label)).toContain("Dry end");
    expect(chartable(roast({ evidence: roughOn("chargeC") }))).toBe(false);
  });

  it("charts a roast with a BT at charge and at two more moments", () => {
    expect(chartable(roast({}))).toBe(true);
    expect(chartable(roast({ turningPointTempC: null, dryEndTempC: null, firstCrackTempC: null }))).toBe(false);
    expect(chartable(roast({ chargeC: null, turningPointTempC: null, dryEndTempC: null }))).toBe(false);
  });

  it("names the profile the roast came from, else the one it was saved as", () => {
    expect(profileOf(roast({ planName: "V4.3", profileName: "V5" }))).toBe("V4.3");
    expect(profileOf(roast({ profileName: "V5" }))).toBe("V5");
    expect(profileOf(roast({}))).toBeNull();
  });

  it("filters by coffee, batch size, and roast or profile name", () => {
    const rows = [roast({ id: "a", number: "R-007", planName: "V4.2" }), roast({ id: "b", number: "R-012", lotId: "idn", lotTitle: "Indonesia Ijen", chargeGrams: 500 })];
    const ids = (f: Omit<Parameters<typeof filterCompare>[1], "roasterId">, roasterId: string | null = null) => filterCompare(rows, { ...f, roasterId }).map((r) => r.id);
    expect(ids({ lotId: "idn", grams: null, query: "" })).toEqual(["b"]);
    expect(ids({ lotId: null, grams: 833, query: "" })).toEqual(["a"]);
    expect(ids({ lotId: null, grams: null, query: "v4.2" })).toEqual(["a"]);
    expect(ids({ lotId: null, grams: null, query: "r-012" })).toEqual(["b"]);
    expect(ids({ lotId: null, grams: null, query: "" }, "m2")).toEqual([]);
  });

  it("splits a roast into drying, Maillard and development, or says there is no dry end", () => {
    expect(phasesOf(roast({}))).toEqual({ dryEnd: 267, firstCrack: 490, drop: 551, developmentPct: 11.1 });
    expect(phasesOf(roast({ dryEndSeconds: null }))).toMatchObject({ dryEnd: null, firstCrack: 490 });
    expect(phasesOf(roast({ firstCrackSeconds: null }))).toBeNull();
  });

  it("names the numbers a roast is missing, and the ones not marked Exact", () => {
    expect(missingOf(roast({}))).toEqual([]);
    expect(missingOf(roast({ evidence: roughOn("chargeC", "dropSeconds") }))).toEqual(["Charge BT not Exact", "Drop time not Exact"]);
    expect(missingOf(roast({ dryEndSeconds: null, dryEndTempC: null, turningPointTempC: null, roastedGrams: null })))
      .toEqual(["Turning point BT", "Dry end", "Roasted weight"]);
  });
});
