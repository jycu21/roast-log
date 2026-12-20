import type { Roaster, RunSheetRow, SheetContext } from "../../shared/api/contracts";
import { assertValidChargeTarget, isReachable } from "../roast/machine";
import { assertValidTrigger } from "../roast/step-trigger";
import { sourced } from "../roast/number-source";
import { isTimed, milestoneOf } from "./run-sheet";

export const needsTypedSheet = (rows: readonly RunSheetRow[]) =>
  rows.some(row => !isTimed(row.time) || row.targetC !== undefined || row.targetSeconds !== undefined);

type Machine = Pick<Roaster, "name" | "controls" | "btProbe" | "verified">;
export const snapshotMachine = (machine: Machine) => ({
  name: machine.name, controls: machine.controls, btProbe: machine.btProbe ?? null, verified: machine.verified === true,
});

const EVENT_ORDER = ["TURN", "DRY_END", "FIRST_CRACK"];

export function validateManualSheet(
  machine: Machine, rows: readonly RunSheetRow[], chargeC: number | null, maxDropC: SheetContext["maxDropC"],
) {
  const errors: string[] = [];
  const review: string[] = [];
  const sensors = machine.btProbe
    ? [{ id: machine.btProbe, label: "BT", kind: "BEAN_TEMP" as const, unit: "CELSIUS" as const }] : [];
  if (!machine.verified || !machine.controls.length) review.push("Check the controls against the roaster on the Roasters page.");
  if (!machine.btProbe) review.push("Set the BT probe name on the Roasters page.");
  if (chargeC === null) review.push("Set the charge BT.");
  else if (!Number.isFinite(chargeC) || chargeC <= 0) errors.push("Charge must be a positive temperature.");
  else if (machine.btProbe) assertValidChargeTarget({ sensors }, { sensorId: machine.btProbe, value: chargeC, unit: "CELSIUS" });
  const channels = new Map(machine.controls.map(c => [c.id, c]));
  const known = new Set<string>();
  const ids = new Set<string>();
  const milestones = new Set<string>();
  const offsets = new Map<string, number>();
  let previousC = -Infinity;
  let dropped = false;
  let previousEvent = -1;
  for (const [i, row] of rows.entries()) {
    const fail = (reason: string) => errors.push(`Step ${i + 1} · ${reason}`);
    const t = row.time;
    const mark = milestoneOf(row);
    const drop = mark === "DROP";
    const validSeconds = (n: number) => Number.isInteger(n) && n >= 0;
    if ((t.kind === "CLOCK" || t.kind === "FC") && !validSeconds(t.seconds) ||
        t.kind === "EVENT" && !validSeconds(t.offset) ||
        row.targetSeconds !== undefined && !validSeconds(row.targetSeconds))
      fail("Use whole seconds, zero or greater.");
    if (row.targetC !== undefined && !(row.targetC > 0)) fail("Use a positive target temperature.");
    if (dropped) fail("Move this step before Drop.");
    if (ids.has(row.id)) fail("Duplicate step ID.");
    ids.add(row.id);
    const after = (event: string, seconds: number) => {
      if (seconds <= (offsets.get(event) ?? -1)) fail("This step repeats or comes before an earlier step.");
      offsets.set(event, seconds);
    };
    if (t.kind === "CHARGE" && i !== 0) fail("Charge must be first.");
    if (t.kind === "CLOCK" || t.kind === "CHARGE") after("CLOCK", t.kind === "CHARGE" ? 0 : t.seconds);
    if (t.kind === "BT" || t.kind === "WINDOW") {
      const low = t.kind === "BT" ? t.c : t.low;
      const high = t.kind === "BT" ? t.c : t.high;
      if (!(low > 0) || (t.kind === "WINDOW" && (!(high > low) || !t.action.trim()))) fail("Enter a rising BT range and what to do in it.");
      if (low <= previousC) fail("BT must go up from step to step, without overlapping an earlier step.");
      if (maxDropC !== null && (high > maxDropC || (!drop && high === maxDropC))) fail("The hard drop limit takes priority.");
      previousC = high;
      if (machine.btProbe) {
        try {
          assertValidTrigger({ sensors }, t.kind === "BT"
            ? { kind: "SENSOR_VALUE", sensorId: t.probe, unit: "CELSIUS", value: sourced(t.c, "ADJUSTED") }
            : { kind: "SENSOR_WINDOW", sensorId: t.probe, unit: "CELSIUS", range: sourced({ min: low, max: high }, "ADJUSTED") });
        } catch { fail("Select the configured BT probe."); }
      }
    }
    if (t.kind === "MANUAL" && !t.cue.trim()) fail("Describe the cue.");
    if (t.kind === "EVENT" || t.kind === "FC") {
      const event = t.kind === "FC" ? "FIRST_CRACK" : t.event;
      const rank = EVENT_ORDER.indexOf(event);
      if (rank < previousEvent) fail("Events must follow roast order.");
      // BT only rises after the turning point, so no rising BT step can come before it.
      if (event === "TURN" && previousC > -Infinity) fail("Turning point must come before any rising BT step.");
      previousEvent = rank;
      after(event, t.kind === "FC" ? t.seconds : t.offset);
    }
    if (mark) {
      if (milestones.has(mark)) fail("Mark each milestone once.");
      if (mark === "DRY_END" && (milestones.has("FIRST_CRACK") || previousEvent > 1)) fail("Dry end must precede first crack.");
      milestones.add(mark);
      // A step marked as an event counts toward the event order, like a step timed from it.
      if (mark !== "DROP") previousEvent = Math.max(previousEvent, EVENT_ORDER.indexOf(mark));
    }
    if (drop) {
      dropped = true;
      if (i === 0) fail("Provide starting settings before drop.");
      if (maxDropC !== null && (row.targetC ?? 0) > maxDropC) fail("Drop target exceeds the hard limit.");
    }
    for (const id of Object.keys(row.settings)) if (!channels.has(id)) fail(`Unknown control ${id}.`);
    for (const c of machine.controls) {
      const value = row.settings[c.id];
      if (value == null) {
        if (!known.has(c.id)) fail(`Set ${c.name} before holding it.`);
        continue;
      }
      if (!isReachable({ min: c.min, max: c.max, increment: c.step }, value) || (c.allowed && !c.allowed.includes(value)))
        fail(`${c.name} cannot use ${value} ${c.unit}.`);
      known.add(c.id);
    }
  }
  if (!dropped) review.push("Mark a final drop condition.");
  if (maxDropC !== null && !(maxDropC > 0)) errors.push("The hard drop limit must be positive.");
  return { errors, review, status: errors.length ? "Invalid" : review.length ? "Needs review" : "Executable" };
}
