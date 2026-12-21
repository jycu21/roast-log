import { describe, expect, it } from "vitest";
import type { LotProfile, RoastSummary, Roaster, RunSheetRow } from "../../../shared/api/contracts";
import { checkpointTemperatures } from "../../../entities/run-sheet/checkpoint-grid";
import { defaultGrid, gridFits, gridPresets, M10_GRID, parseCharge, planSources, planStarts, presetKey, roastSources, sourceWord, startingGrams } from "./plan";

describe("temperature guides", () => {
  it("gives the M10 its 135 to 198 °C preset, and other roasters none", () => {
    expect(checkpointTemperatures(M10_GRID)).toEqual([135, 140, 145, 150, 155, 160, 165, 168, 170, 175, 178, 180, 185, 188, 190, 195, 198]);
    expect(gridPresets({ name: "Kaleido M10" }).map((p) => p.key)).toEqual(["m10", "m10-130", "none"]);
    expect(checkpointTemperatures(gridPresets({ name: "Kaleido M10" })[1]!.grid!)[0]).toBe(130);
    expect(defaultGrid({ name: "Kaleido M10" })).toEqual(M10_GRID);
    expect(gridPresets({ name: "Kaleido M2" }).map((p) => p.key)).toEqual(["none"]);
    expect(defaultGrid({ name: "Kaleido M2" })).toBeUndefined();
  });

  it("names a saved grid by its preset, or as a custom range", () => {
    const presets = gridPresets({ name: "Kaleido M10" });
    expect(presetKey(presets, M10_GRID)).toBe("m10");
    expect(presetKey(presets, undefined)).toBe("none");
    expect(presetKey(presets, { pattern: "05", startC: 130, endC: 195 })).toBe("custom");
  });

  it("only places guides on a sheet without times after charge", () => {
    const row = (time: RunSheetRow["time"]) => ({ id: JSON.stringify(time), time, stage: "", watchFor: "", settings: {} });
    expect(gridFits([row({ kind: "CLOCK", seconds: 0 }), row({ kind: "BT", probe: "BT", c: 150 })])).toBe(true);
    expect(gridFits([row({ kind: "CHARGE" }), row({ kind: "CLOCK", seconds: 285 })])).toBe(false);
  });
});

const sheet = [{ id: "a", time: { kind: "CLOCK" as const, seconds: 0 }, stage: "Charge", watchFor: "", settings: {} }];
const roaster: Roaster = {
  id: "m10", name: "Kaleido M10", lastUsedAt: null, controls: [],
  sizes: [{ grams: 1000, chargeC: 210, rows: sheet }, { grams: 800, chargeC: null, rows: null }],
};
const profile = { name: "R-039", lotId: "l", roasterId: "m10", grams: 1000, roastId: "r", roastNumber: "R-039", chargeC: 214, rows: sheet, firstCrackSeconds: null, dropSeconds: null } satisfies LotProfile;

describe("plan sources", () => {
  it("offers the lot profile, then the machine default, then a blank sheet", () => {
    expect(planSources(roaster, 1000, [profile]).map((s) => [s.label, s.detail, s.chargeC])).toEqual([
      ["Saved profile for this lot · 1000 g", "Saved from R-039", 214],
      ["Roaster default for this size · 1000 g", "Kaleido M10", 210],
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

  it("offers every finished roast, this lot's first, each newest first by the instant they came off", () => {
    const roasts = [
      roast("a", "R-001", "2026-11-14T10:00:00Z", { score: 86.25, planName: "v4.2" }),
      // 09:30 UTC: earlier than R-001, though it reads later as text.
      roast("b", "R-002", "2026-11-14T17:30:00+08:00"),
      roast("c", "R-003", "2026-11-15T10:00:00Z", { chargeGrams: 800, roasterId: "m2" }),
      roast("d", "R-004", "2026-11-16T10:00:00Z", { lotId: "other", lotTitle: "Guji Natural" }),
      roast("e", "R-005", "2026-11-17T10:00:00Z", { draft: true }),
    ];
    expect(roastSources(roasts, "l").map((s) => [s.roastId, s.label, s.detail, s.thisLot])).toEqual([
      ["c", "R-003 · 15 Nov", "800 g · Not cupped yet", true],
      ["a", "R-001 · v4.2 · 14 Nov", "1000 g · SCA 86.25", true],
      ["b", "R-002 · 14 Nov", "1000 g · Not cupped yet", true],
      ["d", "R-004 · 16 Nov", "Guji Natural · 1000 g · Not cupped yet", false],
    ]);
    // Planning 1000 g: this lot's 1000 g roasts come before its 800 g one.
    expect(roastSources(roasts, "l", 1000).map((s) => s.roastId)).toEqual(["a", "b", "c", "d"]);
  });

  it("starts from any saved profile or machine default, with its roaster and batch size", () => {
    const m2: Roaster = { ...roaster, id: "m2", name: "Kaleido M2", sizes: [{ grams: 200, chargeC: 190, rows: sheet }] };
    expect(planStarts([roaster, m2], [profile]).map((s) => [s.kind, s.label, s.detail, s.roasterId, s.grams])).toEqual([
      ["PROFILE", "Saved profile for this lot · 1000 g", "Saved from R-039 · Kaleido M10", "m10", 1000],
      ["DEFAULT", "Roaster default for this size · 1000 g", "Kaleido M10", "m10", 1000],
      ["DEFAULT", "Roaster default for this size · 200 g", "Kaleido M2", "m2", 200],
    ]);
  });

  it("names the roast in change lines", () => {
    expect(sourceWord("ROAST", "R-004")).toBe("R-004");
    expect(sourceWord("ROAST")).toBe("previous roast");
  });
});
