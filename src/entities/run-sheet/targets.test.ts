import { describe, expect, it } from "vitest";
import type { RoastSummary, RunSheetRow } from "../../shared/api/contracts";
import { againstTarget, history, momentTimes, outsideHistory, relatedPairs } from "./targets";

const roast = (number: string, over: Partial<RoastSummary> = {}): RoastSummary => ({
  id: number, number, lotId: "lot", chargeGrams: 833, roastedAt: `2026-12-12T1${number.slice(-1)}:00:00+08:00`, draft: false,
  dryEndSeconds: 270, firstCrackSeconds: 490, dropSeconds: 555, dropTempC: 208, chargeC: 201, dryEndConflict: false,
  sheet: null, rows: [], sourceRows: [], evidence: null, realCompleted: true,
  ...over,
} as unknown as RoastSummary);

describe("plan targets", () => {
  it("reads drying, Maillard, first crack and development times off a roast", () => {
    expect(momentTimes(roast("R-1"))).toEqual({ drying: 270, maillard: 220, firstCrack: 490, development: 65 });
    expect(momentTimes(roast("R-2", { dryEndSeconds: null }))).toEqual({ drying: null, maillard: null, firstCrack: 490, development: 65 });
    expect(momentTimes(roast("R-3", { dryEndSeconds: 500 }))).toEqual({ drying: null, maillard: null, firstCrack: null, development: null });
  });

  it("says whether a time landed inside its target", () => {
    expect(againstTarget({ low: 265, high: 275 }, 270)).toBe("Inside");
    expect(againstTarget({ low: 220, high: 230 }, 218)).toBe("2 s short");
    expect(againstTarget({ low: 60, high: 75 }, 80)).toBe("5 s over");
    expect(againstTarget({ low: 60, high: 75 }, null)).toBe("Not recorded");
  });

  it("gives the range of earlier roasts of the same coffee and batch size, and flags a target outside it", () => {
    const roasts = [roast("R-1"), roast("R-2", { firstCrackSeconds: 480 }), roast("R-3", { chargeGrams: 500, firstCrackSeconds: 400 }),
      roast("R-4", { lotId: "other", firstCrackSeconds: 300 }), roast("R-5", { draft: true, firstCrackSeconds: 600 })];
    const seen = history(roasts, "lot", 833);
    expect(seen.maillard).toEqual({ low: 210, high: 220, n: 2, closestHigh: "R-1", closestLow: "R-2" });
    expect(outsideHistory("Maillard", { low: 235, high: 245 }, seen.maillard)).toBe("Maillard target is 15–25 s above anything this coffee has done. The closest was R-1 at 3:40.");
    expect(outsideHistory("Maillard", { low: 190, high: 200 }, seen.maillard)).toBe("Maillard target is 10–20 s below anything this coffee has done. The closest was R-2 at 3:30.");
    expect(outsideHistory("Maillard", { low: 215, high: 230 }, seen.maillard)).toBeNull();
    expect(outsideHistory("Maillard", { low: 235, high: 245 }, undefined)).toBeNull();
  });

  it("pairs a roast with the ones before and after it of the same coffee and batch size", () => {
    const a = roast("R-1"), b = roast("R-2", { chargeC: 200, firstCrackSeconds: 495 }), c = roast("R-3", { dropTempC: 207 });
    const other = roast("R-4", { chargeGrams: 500 });
    const pairs = relatedPairs(b, [c, other, b, a]);
    expect(pairs.map((p) => `${p.from.number} → ${p.to.number}`)).toEqual(["R-1 → R-2", "R-2 → R-3"]);
    expect(pairs[0]!.change).toBe("Charge 1 °C lower");
    expect(pairs[0]!.moved).toBe("Maillard +5 s · First crack +5 s · Development −5 s");
    expect(pairs[1]!.moved).toBe("Maillard −5 s · First crack −5 s · Development +5 s · Drop BT −1 °C");
  });

  it("compares steps by when they happen and the settings in force, whatever their ids", () => {
    const step = (id: string, c: number | null, heat: number | null): RunSheetRow =>
      ({ id, time: c === null ? { kind: "CHARGE" } : { kind: "BT", probe: "BT", c }, stage: "", watchFor: "", settings: { heat } });
    const a = { ...roast("R-1"), rows: [step("a1", null, 80), step("a2", 170, 60), step("a3", 188, null), step("a4", 195, 40)] };
    const b = { ...roast("R-2"), rows: [step("b1", null, 80), step("b2", 170, 60), step("b3", 188, 50), step("b4", 195, 35)] };
    const same = { ...roast("R-3"), rows: b.rows.map((r) => ({ ...r, id: `x${r.id}` })) };
    expect(relatedPairs(b, [a, b, same]).map((p) => p.change)).toEqual(["Settings differ on 2 steps, from ↑ 188 °C", "Same settings"]);
  });
});
