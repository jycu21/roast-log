import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderApp } from "../../../test/render";

/**
 * The attention band, against the design's seeded state.
 *
 * Batch 04 is the one reference roast filed but not yet cupped (01, 08 and 10
 * are approved). Guatemala Huehue is the standing tolerance case: filed High
 * at Low confidence, drying long on batches 09 (+42 s) and 04 (+34 s).
 */
/**
 * Both layouts render — the breakpoint is CSS, which jsdom does not apply — so
 * every query has to say which tree it means.
 */
const findPanel = async (name: string) => {
  await screen.findAllByLabelText(name);
  const desktop = document.querySelector('[data-layout="attention-desktop"]');
  if (!desktop) throw new Error("desktop layout not rendered");
  return within(desktop as HTMLElement).getByLabelText(name);
};

describe("the attention band", () => {
  it("lists the reference roast that has not been cupped", async () => {
    renderApp("/worklist");
    const references = await findPanel("Cup this reference roast");

    // 01, 08 and 10 are approved; only 04 is pending, so exactly one row.
    const rows = within(references).getAllByRole("link");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("04");
    expect(rows[0]).toHaveTextContent("Guatemala Huehue");
  });

  it("reads the reference status as one line", async () => {
    renderApp("/worklist");
    const references = await findPanel("Cup this reference roast");

    expect(
      within(references).getByText(/Roast OK · not tasted yet/),
    ).toBeInTheDocument();
  });

  it("flags the lot whose drying keeps missing, with its worst miss", async () => {
    renderApp("/worklist");
    const recheck = await findPanel("Drying disagrees with the profile");

    expect(within(recheck).getByText("Guatemala Huehue")).toBeInTheDocument();
    // Batches 09 (+42) and 04 (+34) against a 5:10 midpoint.
    expect(
      within(recheck).getByText("2 roasts off · worst +39 s"),
    ).toBeInTheDocument();
  });

  it("counts each panel in zero-padded mono", async () => {
    renderApp("/worklist");
    // One pending reference, one flagged lot.
    expect(
      within(await findPanel("Cup this reference roast")).getByText("01"),
    ).toBeInTheDocument();
    expect(
      within(await findPanel("Drying disagrees with the profile")).getByText("01"),
    ).toBeInTheDocument();
  });

  it("sends each row somewhere it can be acted on", async () => {
    renderApp("/worklist");
    const references = await findPanel("Cup this reference roast");
    const recheck = await findPanel("Drying disagrees with the profile");

    // The reference opens the cupping sheet; the lot opens its editor.
    expect(
      within(references).getByRole("link", { name: /Cup it/ }),
    ).toHaveAttribute("href", expect.stringContaining("/cupping"));
    expect(
      within(recheck).getByRole("link", { name: /Re-check/ }),
    ).toHaveAttribute("href", expect.stringContaining("/green-lots/"));
  });
});
