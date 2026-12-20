import { expect, it } from "vitest";
import { confirmedTargets, observedCheckpoints, plannedCheckpoints } from "./checkpoint-evidence";
import type { RoastRecord, RunSheetRow } from "../../shared/api/contracts";

const measured = {
  chargeGrams: 500, roastedGrams: 437, dryEndSeconds: 234, dryEndTempC: 165,
  firstCrackSeconds: 445, firstCrackTempC: 201, dropSeconds: 453, dropTempC: 201,
  evidence: {
    version: 1, mode: "FOLLOWED", states: {
      chargeGrams: "CONFIRMED", roastedGrams: "CONFIRMED", dryEndSeconds: "ESTIMATED", dryEndTempC: "COPIED",
      firstCrackSeconds: "CONFIRMED", firstCrackTempC: "CONFIRMED", dropSeconds: "CONFIRMED", dropTempC: "CONFIRMED",
    },
    observations: [], planRevision: 1, plannedChargeC: 197, reviewedAt: null, weightReview: false, dryEndCleared: false,
  },
} satisfies Parameters<typeof confirmedTargets>[0];

it("derives only independently confirmed targets and keeps a real eight-second development", () => {
  expect(confirmedTargets(measured, true)).toEqual({
    firstCrackSeconds: 445, firstCrackTempC: 201, dryEndTempC: null, dryEndSeconds: null,
    dropSeconds: 453, dropTempC: 201, weightLossPct: 12.6, maillardSeconds: null, developmentSeconds: 8,
  });
  expect(Object.values(confirmedTargets(measured, false)).every(x => x === null)).toBe(true);
  expect(confirmedTargets({ ...measured, dropSeconds: 440 }, true)).toMatchObject({
    firstCrackTempC: 201, developmentSeconds: null, weightLossPct: 12.6,
  });
  const decaf = { ...measured, dryEndSeconds: null, firstCrackSeconds: 448, dropSeconds: 535 };
  expect(confirmedTargets(decaf, true)).toMatchObject({ maillardSeconds: null, developmentSeconds: 87 });
  const evidence = { ...measured.evidence, states: { ...measured.evidence.states, dryEndSeconds: "CONFIRMED" as const } };
  expect(confirmedTargets({ ...measured, evidence, dryEndConflict: true }, true).maillardSeconds).toBeNull();
  expect(confirmedTargets({ ...measured, evidence }, true).maillardSeconds).toBe(211);
});

it("keeps off-grid observations, estimates and missing times distinct from a whole-sheet confirmation", () => {
  const input = {
    id: "test", lotId: "example", revision: 3, roasterId: "machine", draft: false,
    evidence: measured.evidence,
  } satisfies Pick<RoastRecord, "id" | "lotId" | "revision" | "roasterId" | "draft" | "evidence">;
  expect(observedCheckpoints(input).observations).toEqual([]);
  const observations = [
    { stepId: "s", controlId: "heat", value: 55, btC: 177.6, seconds: null, state: "ESTIMATED" as const, source: "photo" },
    { stepId: null, controlId: null, value: null, btC: 180, seconds: 371, state: "CONFIRMED" as const },
  ];
  const snapshot = observedCheckpoints({ ...input, evidence: { ...input.evidence, observations } });
  expect(snapshot.observations).toMatchObject(observations);
  expect(snapshot.observations[0]!.unit).toBeNull();
  expect(snapshot.probe).toBeNull();
});

it("abstains from numerical plan features without an identified compatible controller snapshot", () => {
  expect(plannedCheckpoints({ id: "a", revision: 0, lotId: "l", roasterId: "r", rows: [], grams: 627, chargeC: 197 })).toBeNull();
});

it("does not carry a setting from a timed step onto the BT steps after it", () => {
  const machine = { name: "M", btProbe: "BT", verified: true, controls: [{ id: "heat", unit: "%", name: "Heat", step: 5, min: 0, max: 100 }] };
  const step = (id: string, time: RunSheetRow["time"], heat: number | null): RunSheetRow => ({ id, time, stage: "", watchFor: "", settings: { heat } });
  const rows = [
    step("charge", { kind: "CHARGE" }, 80), step("bt150", { kind: "BT", probe: "BT", c: 150 }, null),
    step("timed", { kind: "CLOCK", seconds: 240 }, 70),
    step("bt165", { kind: "BT", probe: "BT", c: 165 }, null), step("bt180", { kind: "BT", probe: "BT", c: 180 }, 50),
    { ...step("drop", { kind: "BT", probe: "BT", c: 205 }, null), milestone: "DROP" },
  ];
  const plan = { id: "p", revision: 1, lotId: "l", roasterId: "r", grams: 833, chargeC: 201, rows,
    sheet: { version: 2, experimental: false, slotId: "833", objective: null, configRevision: 1, notes: "", maxDropC: 208, machine } } as never;
  const heat = (c: number) => plannedCheckpoints(plan)!.checkpoints.find((p) => p.btC === c)!.controls[0];
  expect(heat(150)).toMatchObject({ state: "HOLD", value: 80, sourceStepId: "charge" });
  expect(heat(165)).toMatchObject({ state: "UNKNOWN", value: null, sourceStepId: null });
  expect(heat(180)).toMatchObject({ state: "SET", value: 50 });
});
