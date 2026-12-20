import { describe, expect, it } from "vitest";
import type { Observation, RoastRecord, RunSheetRow } from "../../shared/api/contracts";
import { compatible, controlsAt, earlySteps, evidenceCounts, exactGaps, gridFor, observationBT, progression, repeatReason, repeats, sameBatch, spread } from "./trial";

const sample = (btC: number, seconds: number, extra: Partial<Observation> = {}): Observation =>
  ({ stepId: null, value: null, controlId: null, crossing: "RISING", btC, seconds, state: "CONFIRMED", ...extra });
const row = (id: string, c: number, heat: number): RunSheetRow => ({
  id, stage: "", settings: { heat }, watchFor: "",
  time: c ? { kind: "BT", probe: "BT", c } : { kind: "CHARGE" },
});
function record(id: string): RoastRecord {
  const sourceRows: RunSheetRow[] = [
    row(id + "a", 0, 80), row(id + "b", 165, 70), row(id + "c", 177, 60), row(id + "d", 198, 40),
    { id: id + "e", time: { kind: "FC", seconds: 60 }, milestone: "DROP", settings: {}, stage: "", watchFor: "" },
  ];
  return {
    number: id, roastDate: "2026-12-14", roastedAt: "2026-12-14T10:00:00Z", lotTitle: "Example",
    roasterName: "M", chargeC: 201, dryEndSeconds: null, colour: { bean: null, ground: null },
    score: null, cuppedOn: null, tastingNotes: [], verdict: null, notes: "", nextRoast: null,
    photoId: null, savedAsProfile: false, sourceKind: "PLAN", cupping: null, earlierCuppings: [],
    id, lotId: "lot", roasterId: "M", planId: "plan-" + id, realCompleted: true, draft: false,
    sourceRows, rows: sourceRows.map(r => ({ ...r, why: "" })), chargeGrams: 833.33, roastedGrams: 720,
    firstCrackTempC: 201, firstCrackSeconds: 490, dropSeconds: 555, dropTempC: 208,
    sheet: { version: 2, experimental: false, slotId: "833", objective: null, configRevision: 2, notes: "", maxDropC: 208,
      machine: { name: "M", btProbe: "BT", verified: true, controls: [{ id: "heat", unit: "%", name: "Heat", step: 5, min: 0, max: 100 }] } },
    evidence: { version: 1, dryEndCleared: false, reviewedAt: "2026-12-14T10:00:00Z", mode: "FOLLOWED", states: { firstCrackTempC: "CONFIRMED", chargeGrams: "CONFIRMED",
      roastedGrams: "CONFIRMED", dropSeconds: "CONFIRMED", firstCrackSeconds: "CONFIRMED" },
      observations: [sample(165, 270), sample(175, 320)], plannedChargeC: 201, planRevision: 0,
      session: { id: "A" }, weightReview: false },
  };
}

describe("trial evidence", () => {
  it("only uses ordered confirmed rising endpoints, including custom checkpoints", () => {
    expect(observationBT).toEqual([130, 150, 165, 175, 185, 195]);
    const a = progression([sample(165, 25, { crossing: "FALLING" }), sample(165, 270), sample(175, 320),
      sample(185, 380, { state: "ESTIMATED" }), sample(195, 455, { crossing: undefined }), sample(177, 330)]);
    expect(a.average(165, 175)).toBe(6);
    expect(a.average(175, 177)).toBe(6);
    expect(a.estimates.get(185)).toBe(380);
    expect(a.average(175, 185)).toBeNull();
    expect(a.average(185, 195)).toBeNull();
    expect(a.average(130, 165)).toBeNull();
    expect(a.valid.has(195)).toBe(false);
  });
  it("keeps impossible, duplicate-conflicting and out-of-roast times out of averages", () => {
    for (const second of [269, 270, 601]) {
      expect(progression([sample(165, 270), sample(175, second)], 55, 600).average(165, 175)).toBeNull();
    }
    const trace = progression([sample(130, 50), sample(165, 270), sample(165, 275), sample(175, 320)], 60, 555);
    expect([...trace.conflicts]).toEqual([130, 165]);
    expect(progression([sample(130, 260), sample(150, 280), sample(165, 210), sample(175, 230)]).valid.size).toBe(0);
    expect(trace.average(165, 175)).toBeNull();
  });
  it("uses explicit slots and verified hardware, retains legacy comparisons for context", () => {
    const a = record("a"), b = record("b");
    b.chargeGrams = 833.3;
    expect(compatible(a, b)).toBe(true);
    b.sheet!.configRevision++;
    expect(sameBatch(a, b)).toBe(true);
    expect(compatible(a, b)).toBe(false);
    b.sheet!.slotId = "replacement";
    expect(sameBatch(a, b)).toBe(false);
    b.chargeGrams = a.chargeGrams;
    a.sheet = undefined;
    expect(sameBatch(a, b)).toBe(false);
    b.sheet = undefined;
    expect(sameBatch(a, b)).toBe(true);
    expect(compatible(a, b)).toBe(false);
    b.roasterId = "other";
    expect(sameBatch(a, b)).toBe(false);
  });
  it("aligns effective settings without generating observations or carrying them across early FC", () => {
    const a = record("a");
    expect(gridFor([a])).toHaveLength(19);
    expect(gridFor([a])).toContain(177);
    expect(controlsAt(a, 175)).toEqual([70]);
    expect(controlsAt(a, 178)).toEqual([60]);
    expect(a.evidence!.observations).toHaveLength(2);
    a.firstCrackTempC = 195;
    expect(earlySteps(a.rows, 195).map(r => r.id)).toEqual(["ad"]);
    expect(controlsAt(a, 198)).toBeNull();
    expect(controlsAt(a, 195)).toBeNull();
    expect(repeats([a])).toEqual([]);
    a.evidence!.mode = "PARTIAL";
    expect(controlsAt(a, 175)).toBeNull();
  });
  it("keeps distinct plan copies together but excludes altered profiles, objectives and unreviewed claims", () => {
    const a = record("a"), b = record("b"), c = record("c"), d = record("d"), e = record("e");
    c.evidence!.mode = "CHANGED";
    d.sheet!.objective = { key: "light", label: "Light" };
    e.sourceRows[1]!.settings.heat = 60;
    b.sheet!.experimental = true;
    expect(repeatReason(a, b)).toBeNull();
    expect(repeatReason(a, c)).toBe("Not marked Followed the plan");
    expect(repeatReason(a, d)).toBe("Different goal");
    expect(repeatReason(a, e)).toBe("Different plan steps");
    expect(repeats([a, b, c, d, e])).toEqual([a, b]);
    expect(spread([null, 218])).toBeNull();
    expect(spread([218, 225, 212, 221, 216])).toMatchObject({ n: 5, low: 212, high: 225, mean: 218.4 });
    expect(spread([0, 2])!.sd).toBeCloseTo(Math.sqrt(2));
  });
  it("gives the reason for each excluded roast, including a blocked current roast", () => {
    const first = record("R-001");
    const cases: [string, (r: RoastRecord) => void][] = [
      ["Different batch size", r => { r.sheet!.slotId = "other"; }],
      ["No batch size", r => { r.sheet!.slotId = null; }],
      ["Different BT probe", r => { r.sheet!.machine!.btProbe = "other"; }],
      ["BT probe name not set on the Roasters page", r => { r.sheet!.machine!.btProbe = null; }],
      ["Controls not checked against the roaster", r => { r.sheet!.machine!.verified = false; }],
      ["Different version of the roaster controls", r => { r.sheet!.configRevision++; }],
      ["Different planned charge BT", r => { r.evidence!.plannedChargeC = 199; }],
      ["Different roasting method", r => { r.evidence!.method = "MANUAL"; }],
      ["Different roaster program", r => { r.evidence!.program = "Filter"; }],
      ["Different drop limit", r => { r.sheet!.maxDropC = 210; }],
      ["Different sheet notes", r => { r.sheet!.notes = "Wait"; }],
      ["Check the plan weight", r => { r.evidence!.weightReview = true; }],
      ["Changed some steps", r => { r.rows[0]!.stage = "Start"; }],
      ["FC came early, check steps", r => { r.firstCrackTempC = 195; }],
    ];
    for (const [reason, edit] of cases) {
      const other = record("R-002");
      edit(other);
      expect(repeatReason(first, other)).toBe(reason);
      expect(repeats([first, other])).toEqual([first]);
    }
    first.evidence!.mode = "UNKNOWN";
    const next = record("R-003");
    expect(repeatReason(first, next)).toBe("R-001 · Not marked Followed the plan");
    expect(repeats([first, next])).toEqual([]);
  });

  it("counts each target independently and excludes drafts and non-real records", () => {
    const a = record("a"), b = record("b"), c = record("c"), d = record("d");
    b.evidence!.states.firstCrackTempC = "ESTIMATED";
    b.evidence!.mode = "UNKNOWN";
    c.draft = true;
    d.realCompleted = false;
    const counts = new Map(evidenceCounts([a,b,c,d]).map(([k,v]) => [k,v]));
    expect(counts.get("First crack BT")).toEqual({ n: 1, lots: 1, sessions: 1 });
    expect(counts.get("Maillard time")!.n).toBe(0);
    expect(counts.get("Development time")!.n).toBe(2);
    expect(counts.get("Weight loss")!.n).toBe(2);
    expect(counts.get("Setting changes")!.n).toBe(0);
    const missing = new Map(evidenceCounts([a,b,c,d]).map(([k,,,m]) => [k, m.map(r => r.id)]));
    expect(missing.get("First crack BT")).toEqual(["b"]);
    expect(missing.get("Maillard time")).toEqual(["a", "b"]);
  });

  it("names the numbers a finished roast still needs marked Exact to be compared", () => {
    const a = record("a"), b = record("b");
    b.evidence!.states.firstCrackTempC = "ESTIMATED";
    expect(exactGaps(a)).toEqual(["Drying time", "Maillard time"]);
    expect(exactGaps(b)).toEqual(["First crack BT", "Drying time", "Maillard time"]);
  });
});
