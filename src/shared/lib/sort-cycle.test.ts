import { describe, expect, it } from "vitest";
import { nextSortState, sortIndicator } from "./sort-cycle";

type Column = "roastDate" | "bean";

/**
 * The three-state cycle, and the reason it has to be expressed as absence (§4).
 */
describe("three-state sort cycle", () => {
  it("goes default → asc → desc → default", () => {
    let state = nextSortState<Column>({}, "bean");
    expect(state).toEqual({ sort: "bean", dir: "asc" });

    state = nextSortState(state, "bean");
    expect(state).toEqual({ sort: "bean", dir: "desc" });

    state = nextSortState(state, "bean");
    // Both undefined — NOT a "none" sentinel. The third click has to be
    // expressible in the URL, and the only way to say "no sort" is to have no
    // params at all.
    expect(state).toEqual({ sort: undefined, dir: undefined });
  });

  it("returns to the full cycle after reaching default", () => {
    const cycled = nextSortState<Column>(
      { sort: "bean", dir: "desc" },
      "bean",
    );
    expect(nextSortState(cycled, "bean")).toEqual({
      sort: "bean",
      dir: "asc",
    });
  });

  it("switching columns starts that column at asc, not at the old direction", () => {
    expect(
      nextSortState<Column>({ sort: "bean", dir: "desc" }, "roastDate"),
    ).toEqual({ sort: "roastDate", dir: "asc" });
  });

  it("indicates direction only on the active column", () => {
    expect(sortIndicator<Column>({ sort: "bean", dir: "asc" }, "bean")).toBe("↑");
    expect(sortIndicator<Column>({ sort: "bean", dir: "desc" }, "bean")).toBe("↓");
    expect(sortIndicator<Column>({ sort: "bean", dir: "asc" }, "roastDate")).toBe("");
    expect(sortIndicator<Column>({}, "bean")).toBe("");
  });
});
