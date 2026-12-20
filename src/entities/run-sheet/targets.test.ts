import { describe, expect, it } from "vitest";
import type { RoastSummary, RunSheetRow } from "../../shared/api/contracts";
import { againstTarget, history, momentTimes, outsideHistory, relatedPairs } from "./targets";

const EXACT = { dryEndSeconds: "CONFIRMED", firstCrackSeconds: "CONFIRMED", dropSeconds: "CONFIRMED", dropTempC: "CONFIRMED", chargeC: "CONFIRMED" };
const reviewed = (states: Record<string, string> = EXACT) => ({ mode: "FOLLOWED", states, observations: [] });
const roast = (number: string, over: Partial<RoastSummary> = {}): RoastSummary => ({
  id: number, number, lotId: "lot", roasterId: "m10", chargeGrams: 833, roastedAt: `2026-12-12T1${number.slice(-1)}:00:00+08:00`, draft: false,
  dryEndSeconds: 270, firstCrackSeconds: 490, dropSeconds: 555, dropTempC: 208, chargeC: 201, dryEndConflict: false,
  sheet: null, rows: [], sourceRows: [], evidence: reviewed(), realCompleted: true,
  ...over,
} as unknown as RoastSummary);
const LINE = { lotId: "lot", roasterId: "m10", slotId: null, grams: 833 };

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
    const seen = history(roasts, LINE);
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

  it("counts only Exact numbers from real roasts on the same roaster and batch size", () => {
    const roasts = [
      roast("R-1"),
      roast("R-2", { firstCrackSeconds: 470, evidence: reviewed({ ...EXACT, firstCrackSeconds: "ESTIMATED" }) as never }),
      roast("R-3", { firstCrackSeconds: 400, realCompleted: false }),
      roast("R-4", { firstCrackSeconds: 300, roasterId: "m2" }),
      roast("R-5", { firstCrackSeconds: 480, chargeGrams: 833.3 }),
      roast("R-6", { firstCrackSeconds: 200, chargeGrams: null }),
    ];
    expect(history(roasts, LINE).firstCrack).toEqual({ low: 480, high: 490, n: 2, closestLow: "R-5", closestHigh: "R-1" });
    expect(history(roasts, { ...LINE, grams: null })).toEqual({});
  });

  it("orders roasts saved at the same moment by roast number", () => {
    const at = "2026-12-01T00:00:00Z";
    const line = ["R-001", "R-002", "R-003", "R-004"].map((n, i) => roast(n, { roastedAt: at, firstCrackSeconds: 480 + i * 5 }));
    const pairs = relatedPairs(line[1]!, [line[3]!, line[2]!, line[1]!, line[0]!]);
    expect(pairs.map((p) => `${p.from.number} → ${p.to.number}`)).toEqual(["R-001 → R-002", "R-002 → R-003"]);
    expect(pairs[0]!.moved).toContain("First crack +5 s");
  });

  it("does not call settings the same when they were never recorded", () => {
    const blank: RunSheetRow = { id: "charge", time: { kind: "CLOCK", seconds: 0 }, stage: "Charge", watchFor: "", settings: { heat: null } };
    const unknown = (n: string) => ({ ...roast(n, { evidence: { mode: "UNKNOWN", states: EXACT, observations: [] } as never }), rows: [blank] });
    expect(relatedPairs(unknown("R-2"), [unknown("R-1"), unknown("R-2")])[0]!.change).toBe("Settings not recorded");
  });

  it("matches settings whatever order the controls were saved in, and starts the count at a removed step", () => {
    const step = (id: string, c: number | null, settings: Record<string, number | null>): RunSheetRow =>
      ({ id, time: c === null ? { kind: "CHARGE" } : { kind: "BT", probe: "BT", c }, stage: "", watchFor: "", settings });
    const a = { ...roast("R-1"), rows: [step("a", null, { heat: 80, air: 20 }), step("b", 160, { heat: 60 }), step("c", 180, { air: 40 })] };
    const b = { ...roast("R-2"), rows: [step("a", null, { air: 20, heat: 80 }), step("c", 180, { air: 50 })] };
    const same = { ...roast("R-3"), rows: [step("a", null, { air: 20, heat: 80 }), step("c", 180, { air: 50 })] };
    expect(relatedPairs(b, [a, b, same]).map((p) => p.change)).toEqual(["Settings differ on 2 steps, from ↑ 160 °C", "Same settings"]);
  });
});
