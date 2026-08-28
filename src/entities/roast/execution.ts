/**
 * The two independent axes a reference roast is judged on.
 *
 * They are separate on purpose. Execution asks "did the machine do its job";
 * verdict asks "was the cup worth repeating". A clean roast can cup badly and
 * a stalled one can still taste fine — collapsing them would lose exactly the
 * distinction that makes a reference roast trustworthy.
 *
 * EXECUTION IS SET BY HAND. An earlier draft derived it from the drying miss
 * (beyond ±30 s = stalled) and the project context document still says so, but
 * the design's own (i) panel reads "You set this by hand". A roast can miss its
 * drying target for reasons that are not mechanical, and the comparison strip
 * already flags that separately.
 */

export const ROAST_EXECUTIONS = ["CLEAN", "STALLED"] as const;

export type RoastExecutionValue = (typeof ROAST_EXECUTIONS)[number];

export const CUPPING_VERDICTS = [
  "NOT_YET_CUPPED",
  "APPROVED",
  "REJECTED",
] as const;

export type CuppingVerdictValue = (typeof CUPPING_VERDICTS)[number];

export const EXECUTION_LABEL: Record<RoastExecutionValue, string> = {
  CLEAN: "Roast OK",
  STALLED: "Roast stalled",
};

export const VERDICT_LABEL: Record<CuppingVerdictValue, string> = {
  NOT_YET_CUPPED: "not tasted yet",
  APPROVED: "worth repeating",
  REJECTED: "not worth repeating",
};

/**
 * The two axes read as one line in a table row: "Roast OK · not tasted yet".
 */
export const formatReferenceStatus = (
  execution: RoastExecutionValue | null,
  verdict: CuppingVerdictValue,
): string =>
  `${execution === null ? "Not assessed" : EXECUTION_LABEL[execution]} · ${VERDICT_LABEL[verdict]}`;

export const EXECUTION_TIP =
  "Stalled = the roast had a major energy failure (e.g. it stalled before " +
  "first crack). Its cup can't be used to judge the profile. You set this by hand.";

export const VERDICT_TIP =
  "Whether this exact batch was cupped and judged worth repeating.";

export const REFERENCE_TIP =
  "A past roast of a similar coffee (by measured density) used as your " +
  "starting profile.";
