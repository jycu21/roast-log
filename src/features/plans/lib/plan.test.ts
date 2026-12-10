import { describe, expect, it } from "vitest";
import type { LotProfile, Roaster } from "../../../shared/api/contracts";
import { parseCharge, planSources, sourceWord, startingGrams } from "./plan";

const sheet = [{ id: "a", time: { kind: "CLOCK" as const, seconds: 0 }, stage: "Charge", watchFor: "", settings: {} }];
const roaster: Roaster = {
  id: "m10", name: "Kaleido M10", lastUsedAt: null, controls: [],
  sizes: [{ grams: 1000, chargeC: 210, rows: sheet }, { grams: 800, chargeC: null, rows: null }],
};
const profile = { lotId: "l", roasterId: "m10", grams: 1000, roastId: "r", roastNumber: "R-039", chargeC: 214, rows: sheet, firstCrackSeconds: null, dropSeconds: null } satisfies LotProfile;

describe("plan sources", () => {
  it("offers the lot profile, then the machine default, then a blank sheet", () => {
    expect(planSources(roaster, 1000, [profile]).map((s) => [s.label, s.detail, s.chargeC])).toEqual([
      ["Lot profile · 1000 g", "Saved from R-039", 214],
      ["Machine default · 1000 g", "Kaleido M10", 210],
      ["Blank sheet", null, null],
    ]);
  });

  it("leaves out a source that has no sheet for the size", () => {
    expect(planSources(roaster, 800, [profile]).map((s) => s.kind)).toEqual(["BLANK"]);
  });

  it("plans a profile's size first, else the largest size", () => {
    expect(startingGrams(roaster, [{ ...profile, grams: 800 }])).toBe(800);
    expect(startingGrams(roaster, [])).toBe(1000);
    expect(startingGrams({ ...roaster, sizes: [] }, [])).toBeNull();
  });

  it("names sources the way the change templates do", () => {
    expect(sourceWord("PROFILE")).toBe("profile");
    expect(sourceWord("BLANK")).toBeNull();
  });

  it("reads the charge temperature", () => {
    expect(parseCharge("214")).toBe(214);
    expect(parseCharge(" ")).toBeNull();
    expect(parseCharge("hot")).toBeUndefined();
  });
});
