import { describe, expect, it } from "vitest";
import { sortWorkItems, workItemState, WORK_ITEM_LABEL } from "./work-items";
import type { DeferredWorkItem } from "../../shared/api/contracts";

const NOW = Date.parse("2026-08-28T09:00:00.000Z");
const inDays = (days: number) =>
  new Date(NOW + days * 24 * 60 * 60 * 1000).toISOString();

const item = (over: Partial<DeferredWorkItem> = {}): DeferredWorkItem => ({
  id: "work-1",
  kind: "TASTE_ROAST",
  status: "PENDING",
  createdAt: "2026-08-28T09:00:00.000Z",
  actionableAt: null,
  completedAt: null,
  roastId: "roast-1",
  lotId: null,
  experimentId: null,
  note: null,
  ...over,
});

/**
 * THE ASSERTION THIS MODULE EXISTS FOR.
 *
 * A tasting planned for days after the drop must not read as urgent the moment
 * the roast is logged. That is the difference between a worklist that answers
 * "what can I do now" and one that lists every empty field until nobody opens
 * it any more.
 */
describe("a future task is not urgent", () => {
  it("is FUTURE while its date has not arrived", () => {
    const state = workItemState(item({ actionableAt: inDays(4) }), NOW);
    expect(state.kind).toBe("FUTURE");
    expect(state.label).toBe("In 4 days");
    expect(state.label).not.toMatch(/now/i);
  });

  it("becomes actionable once the date passes", () => {
    expect(workItemState(item({ actionableAt: inDays(-1) }), NOW).kind).toBe(
      "ACTIONABLE",
    );
  });

  it("is actionable exactly on the boundary", () => {
    expect(
      workItemState(item({ actionableAt: new Date(NOW).toISOString() }), NOW)
        .kind,
    ).toBe("ACTIONABLE");
  });

  it("says tomorrow rather than in 1 days", () => {
    expect(workItemState(item({ actionableAt: inDays(0.5) }), NOW).label).toBe(
      "Tomorrow",
    );
  });
});

describe("when no date was given", () => {
  it("treats null as available, not as scheduled", () => {
    // Null means "whenever" — which can be done now, but nobody planned it.
    expect(workItemState(item({ actionableAt: null }), NOW).kind).toBe(
      "ACTIONABLE",
    );
  });

  /**
   * NO REST DURATION IS INVENTED HERE. An unreadable date is not a licence to
   * guess when a coffee will be ready; the item stays available and the server
   * remains the only thing that schedules anything.
   */
  it("does not guess a schedule from an unreadable date", () => {
    expect(workItemState(item({ actionableAt: "not a date" }), NOW).kind).toBe(
      "ACTIONABLE",
    );
  });
});

describe("finished work", () => {
  it("reads as complete", () => {
    expect(workItemState(item({ status: "COMPLETED" }), NOW)).toEqual({
      kind: "COMPLETE",
      label: "Done",
    });
    expect(workItemState(item({ status: "DISMISSED" }), NOW).kind).toBe(
      "COMPLETE",
    );
  });

  it("stays complete even with a future date on it", () => {
    expect(
      workItemState(
        item({ status: "COMPLETED", actionableAt: inDays(4) }),
        NOW,
      ).kind,
    ).toBe("COMPLETE");
  });
});

describe("ordering", () => {
  it("puts what can be done now above what cannot", () => {
    const sorted = sortWorkItems(
      [
        item({ id: "future", actionableAt: inDays(4) }),
        item({ id: "done", status: "COMPLETED" }),
        item({ id: "now", actionableAt: null }),
      ],
      NOW,
    );
    expect(sorted.map((entry) => entry.id)).toEqual(["now", "future", "done"]);
  });
});

describe("naming", () => {
  it("names every kind in the roaster's words", () => {
    expect(WORK_ITEM_LABEL.ATTACH_CURVE_SCREENSHOT).toBe("Attach roast curve");
    expect(WORK_ITEM_LABEL.CONCLUDE_EXPERIMENT).toBe("Conclude experiment");
    // No internal vocabulary leaks to the screen.
    for (const label of Object.values(WORK_ITEM_LABEL))
      expect(label).not.toMatch(/_|KIND|STATUS/);
  });
});
