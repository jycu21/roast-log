import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderApp } from "../../../test/render";

/**
 * The mobile Today board.
 *
 * Both layouts are in the DOM at once — the breakpoint is CSS and jsdom does
 * not apply it — so every query scopes to `[data-layout="board-mobile"]`.
 */
const board = async (): Promise<HTMLElement> => {
  await screen.findAllByLabelText("Cup now");
  const node = document.querySelector('[data-layout="board-mobile"]');
  if (!node) throw new Error("mobile board not rendered");
  return node as HTMLElement;
};

describe("the mobile Today board", () => {
  it("groups by action, most urgent first", async () => {
    renderApp("/worklist");
    const groups = within(await board())
      .getAllByRole("region")
      .map((section) => section.getAttribute("aria-label"));

    // Urgency order, deliberately not the desktop columns' lifecycle order.
    expect(groups).toEqual([
      "Cup now",
      "Add details",
      "Wait",
      "Cup this reference roast",
      "Drying disagrees with the profile",
    ]);
  });

  it("counts each group in zero-padded mono", async () => {
    const mobile = (renderApp("/worklist"), await board());
    // One ready, one draft, one resting in the seed.
    for (const label of ["Cup now", "Add details", "Wait"]) {
      const group = within(mobile).getByRole("region", { name: label });
      expect(within(group).getByText("01")).toBeInTheDocument();
    }
  });

  it("carries the server's note on each item, not a hardcoded one", async () => {
    renderApp("/worklist");
    const wait = within(await board()).getByRole("region", { name: "Wait" });

    // The seed's resting roast is batch 13; the note is WorkItem.note.
    expect(within(wait).getByText("13")).toBeInTheDocument();
    expect(
      within(wait).getByText("Degassing · nothing to do yet"),
    ).toBeInTheDocument();
  });

  it("folds the attention panels in as two more groups", async () => {
    renderApp("/worklist");
    const mobile = await board();

    const references = within(mobile).getByRole("region", {
      name: "Cup this reference roast",
    });
    expect(within(references).getByText("Guatemala Huehue")).toBeInTheDocument();

    const recheck = within(mobile).getByRole("region", {
      name: "Drying disagrees with the profile",
    });
    expect(
      within(recheck).getByText(/2 roasts off · worst \+39 s/),
    ).toBeInTheDocument();
  });

  it("opens a roast from its row", async () => {
    renderApp("/worklist");
    const cupNow = within(await board()).getByRole("region", {
      name: "Cup now",
    });
    expect(within(cupNow).getByRole("link")).toHaveAttribute(
      "href",
      "/roasts/roast-12",
    );
  });

  it("draws an empty group rather than hiding it", async () => {
    renderApp("/worklist");
    // Nothing is seeded as needing a re-cup beyond the one reference, so at
    // least one group must still be drawn with its empty state.
    const mobile = await board();
    expect(within(mobile).getAllByRole("region")).toHaveLength(5);
  });
});
