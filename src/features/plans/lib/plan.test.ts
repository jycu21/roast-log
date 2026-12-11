import { describe, expect, it } from "vitest";
import type { LotProfile, RoastSummary, Roaster } from "../../../shared/api/contracts";
import { parseCharge, planSources, roastSources, sourceWord, startingGrams } from "./plan";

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

describe("roast sources", () => {
  const roast = (id: string, number: string, roastedAt: string, overrides: Partial<RoastSummary> = {}) => ({
    id, number, roastDate: roastedAt.slice(0, 10), roastedAt, draft: false, lotId: "l", lotTitle: "Inzovu PB", roasterId: "m10",
    roasterName: "Kaleido M10", chargeGrams: 1000, chargeC: 214, roastedGrams: 862, dropTempC: null, dryEndSeconds: null,
    firstCrackSeconds: null, dropSeconds: null, colour: { bean: null, ground: null }, score: null, cuppedOn: null, tastingNotes: [],
    verdict: null, notes: "", nextRoast: null, photoId: null, savedAsProfile: false, ...overrides,
  }) as RoastSummary;

  it("offers this lot's roasts on this roaster at any size, newest first by the instant they came off", () => {
    const roasts = [
      roast("a", "R-001", "2026-11-14T10:00:00Z", { score: 86.25 }),
      // 09:30 UTC: earlier than R-001, though it reads later as text.
      roast("b", "R-002", "2026-11-14T17:30:00+08:00"),
      roast("c", "R-003", "2026-11-15T10:00:00Z", { chargeGrams: 800 }),
      roast("d", "R-004", "2026-11-16T10:00:00Z", { roasterId: "m2" }),
      roast("e", "R-005", "2026-11-17T10:00:00Z", { draft: true }),
    ];
    expect(roastSources(roasts, "m10").map((s) => [s.roastId, s.label, s.detail])).toEqual([
      ["c", "R-003 · 15 Nov", "800 g · Not cupped yet"],
      ["a", "R-001 · 14 Nov", "1000 g · SCA 86.25"],
      ["b", "R-002 · 14 Nov", "1000 g · Not cupped yet"],
    ]);
  });

  it("names the roast in change lines", () => {
    expect(sourceWord("ROAST", "R-004")).toBe("R-004");
    expect(sourceWord("ROAST")).toBe("previous roast");
  });
});
