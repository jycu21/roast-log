import { changedInstructions, conflictsWithSheet } from "../../src/entities/run-sheet/execution";
import type { AsRoastedRow, ExecutionMode, Observation, RunSheetRow } from "../../src/shared/api/contracts";

export type ReviewCheck = { rows: AsRoastedRow[] } | { error: string };

/**
 * What a review claims about the sheet, checked against it: followed needs the
 * sheet unchanged, changed needs a real change. Returns the rows to keep as roasted.
 */
export const checkReview = ({ mode, linked, sourceRows, rows, observations }: {
  mode: ExecutionMode;
  /** The sheet came from this roast's own plan. */
  linked: boolean;
  sourceRows: RunSheetRow[];
  rows: AsRoastedRow[];
  observations: Observation[];
}): ReviewCheck => {
  if ((mode === "FOLLOWED" || mode === "CHANGED") && !linked) return { error: "Confirm only the linked plan." };
  if (observations.some(o => o.stepId && !sourceRows.some(row => row.id === o.stepId)))
    return { error: "Choose an instruction on the saved sheet." };
  const exceptions = conflictsWithSheet(sourceRows, observations);
  const edited = rows.length > 0 && changedInstructions(sourceRows, rows);
  if (mode === "FOLLOWED") {
    if (exceptions) return { error: "Confirm the remaining instructions using Followed with changes." };
    if (edited) return { error: "Review the recorded changes before confirming the plan." };
    // Cues belong to the sheet. Only observations carry actual intervention times.
    return { rows: rows.length ? rows : sourceRows.map(row => ({ ...row, why: "" })) };
  }
  if (mode === "CHANGED") {
    if (!edited && !exceptions) return { error: "Record the changed settings or select partial coverage." };
    if (edited && conflictsWithSheet(rows, observations)) return { error: "Check the conflicting observation and edited setting." };
    // Sparse observations stay separate. Never persist a merged plan as actual readings.
    if (!edited) return { rows: [] };
  }
  return { rows };
};
