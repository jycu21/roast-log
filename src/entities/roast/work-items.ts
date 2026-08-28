import type {
  DeferredWorkItem,
  DeferredWorkItemKind,
} from "../../shared/api/contracts";

/**
 * What the worklist is allowed to say about a deferred task.
 *
 * The question it answers is "what can I meaningfully do now?", not "what
 * fields are still empty". Those produce very different lists: the second one
 * grows without bound, never empties, and stops being read.
 *
 * `actionableAt` IS THE SERVER'S. A tasting planned for four days after the
 * drop must not look urgent the moment the roast is logged, and the client has
 * no business inventing a rest duration to decide that for itself. Null means
 * "whenever" — which is available now, but was never scheduled.
 */

export const WORK_ITEM_LABEL: Record<DeferredWorkItemKind, string> = {
  ATTACH_CURVE_SCREENSHOT: "Attach roast curve",
  MEASURE_ROAST_COLOUR: "Measure roast colour",
  TASTE_ROAST: "Taste roast",
  CONTROLLED_COMPARISON: "Compare roasts",
  CONCLUDE_EXPERIMENT: "Conclude experiment",
  REVIEW_HISTORICAL_SOURCE_STATUS: "Resolve historical status",
};

export type WorkItemStateKind = "ACTIONABLE" | "FUTURE" | "COMPLETE";

export interface WorkItemState {
  kind: WorkItemStateKind;
  label: string;
}

/**
 * Three states, and the middle one is the point.
 *
 * A future task is visible — so the roaster knows it is coming — without being
 * dressed as something to do right now.
 */
export const workItemState = (
  item: Pick<DeferredWorkItem, "status" | "actionableAt">,
  nowMs: number,
): WorkItemState => {
  if (item.status === "COMPLETED") return { kind: "COMPLETE", label: "Done" };
  if (item.status === "DISMISSED") return { kind: "COMPLETE", label: "Dismissed" };

  if (item.actionableAt === null) return { kind: "ACTIONABLE", label: "Now" };

  const due = Date.parse(item.actionableAt);
  // An unreadable date is not a licence to guess. Treat it as available rather
  // than inventing a schedule the server did not send.
  if (!Number.isFinite(due)) return { kind: "ACTIONABLE", label: "Now" };

  return due <= nowMs
    ? { kind: "ACTIONABLE", label: "Now" }
    : { kind: "FUTURE", label: formatWhen(due, nowMs) };
};

/**
 * How far off a future task is, in the roaster's terms.
 *
 * Days, not a timestamp: the useful fact is "not yet, come back Thursday",
 * and a precise instant implies a precision the schedule does not have.
 */
const formatWhen = (dueMs: number, nowMs: number): string => {
  const days = Math.ceil((dueMs - nowMs) / (24 * 60 * 60 * 1000));
  if (days <= 1) return "Tomorrow";
  return `In ${days} days`;
};

/** Open tasks first, and among those the ones that can actually be done. */
export const sortWorkItems = <T extends Pick<DeferredWorkItem, "status" | "actionableAt" | "createdAt">>(
  items: readonly T[],
  nowMs: number,
): readonly T[] => {
  const rank = (item: T): number => {
    const state = workItemState(item, nowMs);
    return state.kind === "ACTIONABLE" ? 0 : state.kind === "FUTURE" ? 1 : 2;
  };
  return items
    .slice()
    .sort(
      (a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt),
    );
};
