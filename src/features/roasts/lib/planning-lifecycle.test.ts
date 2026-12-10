import { describe, expect, it } from "vitest";

import {
  authoredStartingProfiles,
  calibrate,
  type MachineBatchProfile,
} from "../../../entities/roast/batch-profile";
import {
  deserializeProfile,
  serializeProfile,
} from "../../../entities/roast/batch-profile-store";
import { applyCorrections } from "../../../entities/roast/control-sequence";
import { CUP_GOAL_OFFSETS } from "../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { M10_CONFIG } from "../../../entities/roast/machine";
import { resolvePlan } from "../../../entities/roast/resolve-plan";
import { projectRunSheet } from "./run-sheet-columns";
import { selectFirstRoast, type SameLotRoast } from "./first-roast-selection";

/**
 * THE ENGINE-LEVEL ACCEPTANCE GATE.
 *
 * Engine-level, not product-level: it composes the modules directly. The live
 * UI does not yet plan through them, so a second gate starting at quick entry
 * is still owed — see docs/IMPLEMENTATION-REVIEW.md section 5.
 *
 * Every piece below is tested on its own elsewhere. What this proves is that
 * composing them preserves every semantic fact end to end — and that a later
 * edit to the profile or the rule does not rewrite a decision already made.
 */

const profileAt = (g: number, from = authoredStartingProfiles(M10_CONFIG)) =>
  from.find((p) => p.nominalBatchSizeG === g)!;

const green = {
  densityGramsPerLitre: 845,
  moisturePct: 11.4,
  baseProcess: "WASHED" as const,
  processingTraits: [],
  extra: [],
};

const plan = (
  profile: MachineBatchProfile,
  heuristic: { id: string; version: string; choose: typeof GENERIC_V1.choose } = GENERIC_V1,
  sameLot: SameLotRoast[] = [],
) =>
  selectFirstRoast({
    machine: M10_CONFIG,
    profile,
    heuristic,
    green,
    cupGoal: "OMNI",
    cupGoalOffsets: CUP_GOAL_OFFSETS.OMNI,
    sameLot,
    shortlist: [],
  });

describe("a coffee from nothing, through a roast, to the next plan", () => {
  it("carries semantics all the way round the loop", () => {
    // 1. A new coffee on the M10's 800 g profile.
    const profile = profileAt(800);
    const first = plan(profile);
    expect(first.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(first.finalChargeBias).toBe("STRONGER");

    // 2. Resolved against THAT profile's numbers, with its semantic triggers.
    const resolved = resolvePlan({
      machine: M10_CONFIG, profile,
      chargeBias: "STRONGER", earlyEnergyBias: "STRONGER",
      cupGoal: CUP_GOAL_OFFSETS.OMNI, heuristic: GENERIC_V1,
    });
    expect(resolved.resolvedCharge).toEqual({ sensorId: "beadProbe", value: 213, unit: "CELSIUS" });
    const s11 = resolved.resolvedSequence.find((s) => s.stepId === "s11")!;
    expect(s11.trigger).toMatchObject({ kind: "PHASE_FRACTION", fraction: { value: 0.45 } });

    // 3. Persisted and reloaded — the RELATIONSHIP survives, not its result.
    const reloaded = deserializeProfile(serializeProfile(profile));
    expect(reloaded).toEqual(profile);

    // 4. Rendered. Columns are the machine's; the cue is what was snapshotted.
    const sheet = projectRunSheet(M10_CONFIG, resolved.resolvedSequence, resolved.resolvedCues);
    expect(sheet.columns.map((c) => c.label)).toEqual(["Heat", "Air", "Drum"]);
    expect(sheet.rows.find((r) => r.stepId === "s11")!.conditionSource).toBe("STARTING_GUESS");
    expect(sheet.unmeasuredBaselines).toContain("dry end");

    // 5. Executed, with one correction.
    const executed = applyCorrections(resolved.resolvedSequence, [
      { kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s13", channelId: "heater", actualValue: 45 },
    ]);
    expect(executed.needsConfirmation).toEqual([]);
    const s13 = executed.sequence.find((s) => s.stepId === "s13")!;
    expect(s13.setpoints.find((sp) => sp.channelId === "heater")!.value).toBe(45);
    // The trigger came through the correction untouched.
    expect(s13.trigger).toEqual(
      resolved.resolvedSequence.find((s) => s.stepId === "s13")!.trigger,
    );

    // 6. Cupped well, marked the reference for this lot.
    const reference: SameLotRoast = {
      id: "21", batch: "21", machineBatchProfileId: profile.id,
      cuppingVerdict: "APPROVED", isReference: true, reachedDrop: true,
      corrections: [], advisorState: null, acceptedChange: null,
      executedSequence: executed.sequence.map((s) => ({
        stepId: s.stepId, stage: s.stage, trigger: s.trigger,
        setpoints: s.setpoints.map((sp) => ({ channelId: sp.channelId, value: sp.value })),
      })),
    };

    // 7. The NEXT plan reproduces the executed semantics, not the original plan.
    const second = plan(profile, GENERIC_V1, [reference]);
    expect(second.basis.kind).toBe("COPIED_FROM_REFERENCE");
    const copied = second.resolved!.resolvedSequence.find((s) => s.stepId === "s13")!;
    expect(copied.setpoints.find((sp) => sp.channelId === "heater")!.value).toBe(45);
    expect(copied.trigger).toEqual(s13.trigger);
    // And the green rule did not run again.
    expect(second.record.chargeRows).toEqual([]);
  });
});

describe("later edits do not rewrite a decision already made", () => {
  it("moves a NEW plan's cue when an baseline is calibrated, and not the old one", () => {
    const profile = profileAt(800);
    const before = resolvePlan({
      machine: M10_CONFIG, profile,
      chargeBias: "STANDARD", earlyEnergyBias: "STANDARD",
      cupGoal: CUP_GOAL_OFFSETS.OMNI, heuristic: GENERIC_V1,
    });
    const savedCue = structuredClone(before.resolvedCues.find((c) => c.stepId === "s11")!);

    const calibrated = calibrate(profile, { kind: "PROFILE_FIELD", field: "dryEndTempC" }, 168, "MACHINE_DEFAULT");
    const after = resolvePlan({
      machine: M10_CONFIG, profile: calibrated,
      chargeBias: "STANDARD", earlyEnergyBias: "STANDARD",
      cupGoal: CUP_GOAL_OFFSETS.OMNI, heuristic: GENERIC_V1,
    });

    expect(after.resolvedCues.find((c) => c.stepId === "s11")!.value)
      .not.toBe(savedCue.value);
    expect(before.resolvedCues.find((c) => c.stepId === "s11")).toEqual(savedCue);
    expect(before.profileRevision).toBe(0);
    expect(after.profileRevision).toBe(1);
  });

  it("keeps the heuristic version that made the plan, after the rule moves on", () => {
    const profile = profileAt(800);
    const old = plan(profile, { ...GENERIC_V1, version: "1.0.0"});
    const fresh = plan(profile, { ...GENERIC_V1, version: "2.0.0"});
    expect(old.record.heuristicVersion).toBe("1.0.0");
    expect(fresh.record.heuristicVersion).toBe("2.0.0");
  });

  it("never lets one profile's calibration move another's numbers", () => {
    const all = authoredStartingProfiles(M10_CONFIG);
    const at500 = profileAt(500, all);
    const at1000 = profileAt(1000, all);
    const calibrated = calibrate(at500, { kind: "BASE_SETPOINT", stepId: "s5", channelId: "heater" }, 95, "MACHINE_DEFAULT");

    const untouched = resolvePlan({
      machine: M10_CONFIG, profile: at1000,
      chargeBias: "STANDARD", earlyEnergyBias: "STANDARD",
      cupGoal: CUP_GOAL_OFFSETS.OMNI, heuristic: GENERIC_V1,
    });
    expect(
      untouched.resolvedSequence.find((s) => s.stepId === "s5")!
        .setpoints.find((sp) => sp.channelId === "heater")!.value,
    ).toBe(100);
    expect(calibrated.revision).toBe(1);
    expect(at1000.revision).toBe(0);
  });
});
