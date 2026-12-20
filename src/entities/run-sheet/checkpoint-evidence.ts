import type { CheckpointGrid, Plan, RoastRecord, RoastSummary } from "../../shared/api/contracts";
import { percentage, weightLossFraction } from "../../shared/lib/roast-ratios";
import { validateManualSheet } from "./manual-sheet";
import { projectCheckpoints } from "./checkpoint-grid";
import { milestoneOf } from "./run-sheet";

/**
 * One versioned vector per plan revision. The allowlist intentionally excludes
 * actuals, post-roast markers, evaluation, approval and free text.
 * The grid is an alignment tool. Which holds the operator chose to display is
 * not an additional action or an independent training example.
 */
type Prospective = Pick<Plan, "id" | "revision" | "lotId" | "roasterId" | "grams" | "sheet" | "chargeC" | "rows">;

// Alignment is supplied by an analysis, never inferred from a specific editor
// preference. Omit it for just the original BT instructions.
export function plannedCheckpoints(plan: Prospective, alignment?: CheckpointGrid) {
  const snapshot = plan.sheet;
  const machine = snapshot?.machine;
  if (!snapshot || !machine?.verified || !machine.btProbe || plan.revision == null) return null;
  if (validateManualSheet(machine, plan.rows, plan.chargeC, snapshot.maxDropC).status !== "Executable") return null;
  const { rows, virtualIds, notices } = projectCheckpoints(
    plan.rows, alignment, machine.btProbe, snapshot.maxDropC,
  );
  const prior = new Map<string, { value: number; stepId: string }>();
  const checkpoints = rows.flatMap((row, index) => {
    // Only a BT step, or the starting settings, sit on the BT axis. A setting changed at a
    // time or event cue leaves that control unknown at later BT steps until a BT step sets it.
    const t = row.time;
    const onAxis = (t.kind === "BT" && t.probe === machine.btProbe) ||
      (index === 0 && (t.kind === "CHARGE" || (t.kind === "CLOCK" && t.seconds === 0)));
    for (const [id, value] of Object.entries(row.settings)) {
      if (value == null) continue;
      if (onAxis) prior.set(id, { value, stepId: row.id });
      else prior.delete(id);
    }
    if (row.time.kind !== "BT" || row.time.probe !== machine.btProbe || milestoneOf(row) === "DROP") return [];
    return [{
      btC: row.time.c, stepId: virtualIds.has(row.id) ? null : row.id,
      controls: machine.controls.map(({ id, unit }) => {
        const set = prior.get(id);
        return { id, unit, value: set?.value ?? null, sourceStepId: set?.stepId ?? null,
          state: !set ? "UNKNOWN" : set.stepId === row.id ? "SET" : "HOLD" };
      }),
    }];
  });
  return {
    version: 1, kind: "PLAN", planId: plan.id, planRevision: plan.revision, lotId: plan.lotId,
    roasterId: plan.roasterId, configRevision: snapshot.configRevision, probe: machine.btProbe,
    objectiveKey: snapshot.objective?.key ?? null, slotId: snapshot.slotId, intendedGrams: plan.grams,
    plannedChargeC: plan.chargeC, hardDropC: snapshot.maxDropC, alignment: alignment ?? null,
    // Preserve off-grid interventions and event order alongside the sampled settings.
    instructions: plan.rows.map(row => ({ id: row.id, time: { ...row.time }, settings: { ...row.settings }, milestone: milestoneOf(row) })),
    checkpoints, notices,
  } as const;
}

type Measurements = Pick<RoastSummary, "chargeGrams" | "roastedGrams" | "evidence" | "dryEndConflict" |
  "firstCrackSeconds" | "firstCrackTempC" | "dryEndSeconds" | "dryEndTempC" | "dropSeconds" | "dropTempC">;

/** Extract each label independently. A reviewed program cannot confirm its outcomes. */
export function confirmedTargets(input: Measurements, realCompleted: boolean) {
  const confirmed = (key: Exclude<keyof Measurements, "evidence" | "dryEndConflict">) => {
    const value = input[key];
    return realCompleted && input.evidence?.states[key] === "CONFIRMED" && value != null && value > 0 ? value : null;
  };
  const dryEnd = input.dryEndConflict ? null : confirmed("dryEndSeconds");
  const fc = confirmed("firstCrackSeconds");
  const drop = confirmed("dropSeconds");
  const ordered = (dryEnd == null || fc == null || dryEnd < fc) &&
    (drop == null || ((fc == null || fc < drop) && (dryEnd == null || dryEnd < drop)));
  return {
    firstCrackTempC: confirmed("firstCrackTempC"),
    dryEndTempC: input.dryEndConflict ? null : confirmed("dryEndTempC"),
    dropTempC: confirmed("dropTempC"),
    dryEndSeconds: ordered ? dryEnd : null, firstCrackSeconds: ordered ? fc : null, dropSeconds: ordered ? drop : null,
    maillardSeconds: ordered && dryEnd != null && fc != null ? fc - dryEnd : null,
    developmentSeconds: ordered && fc != null && drop != null ? drop - fc : null,
    weightLossPct: percentage(weightLossFraction(confirmed("chargeGrams"), confirmed("roastedGrams"))),
  };
}

/** Sparse evidence only. No nearest-BT matching, forward fill, inferred time,
 * or reconstruction from reviewed instructions. Preserve observations off grid. */
export function observedCheckpoints(roast: Pick<RoastRecord, "id" | "revision" | "draft" | "sheet" | "evidence" | "roasterId" | "lotId">) {
  const machine = roast.sheet?.machine;
  return {
    version: 1, kind: "OBSERVATIONS", roastId: roast.id, recordRevision: roast.revision ?? null,
    lotId: roast.lotId, roasterId: roast.roasterId, draft: roast.draft, slotId: roast.sheet?.slotId ?? null,
    probe: machine?.btProbe ?? null, configRevision: roast.sheet?.configRevision ?? null,
    observations: (roast.evidence?.observations ?? []).map((o, index) => ({
      ...o, index, unit: machine?.controls.find(c => c.id === o.controlId)?.unit ?? null,
    })),
  } as const;
}
