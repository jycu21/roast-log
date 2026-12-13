import type { ExecutionReview, Observation, RunSheetRow } from "../../shared/api/contracts";
import { heldSetting, sameSheetTime } from "./run-sheet";

/** Compare instructions by row and control identity, independent of JSON key order. */
export const changedInstructions = (source: RunSheetRow[], rows: RunSheetRow[]) =>
  rows.length !== source.length || rows.some((actual, index) => {
    const step = source[index]!;
    const controls = new Set([...Object.keys(step.settings), ...Object.keys(actual.settings)]);
    return actual.id !== step.id || !sameSheetTime(actual.time, step.time) ||
      actual.milestone !== step.milestone || actual.stage !== step.stage ||
      [...controls].some(id => actual.settings[id] !== step.settings[id]);
  });

export const conflictsWithSheet = (rows: RunSheetRow[], observations: Observation[]) =>
  observations.some(({ stepId, controlId, value }) => {
    if (!stepId || !controlId || value === null) return false;
    const index = rows.findIndex(row => row.id === stepId);
    return index < 0 || heldSetting(rows, index, controlId) !== value;
  });

export const reviewedSheet = (review?: ExecutionReview | null) =>
  review?.mode === "FOLLOWED" || review?.mode === "CHANGED" ||
  (review?.mode === "PARTIAL" && review.completeManualSheet === true);
