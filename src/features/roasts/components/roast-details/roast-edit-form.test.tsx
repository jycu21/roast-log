import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { queryRoast } from "../../../../test/db";

/**
 * The comparison strip and the advisor, against the design's seeded state.
 *
 * Batch 10 is the good case — a saved Fruity black plan, drying at −4 s, first
 * crack inside its window, and a "Sweet & clear" cupping so the advisor shows
 * R-00. Batch 09 is the stalled case: drying +42 s and marked STALLED by hand,
 * so the advisor swaps to its mechanical variant.
 */
const openEdit = async (roastId: string) => {
  renderApp(`/roasts/${roastId}/edit`);
  return screen.findByRole("dialog");
};

describe("the comparison strip", () => {
  it("reads batch 10 against its saved plan", async () => {
    const dialog = await openEdit("roast-10");

    expect(within(dialog).getByText("−4 s")).toBeInTheDocument();
    expect(within(dialog).getByText("within expected")).toBeInTheDocument();
    // Fruity black: drying 5:00–5:20 + Maillard 3:00–3:15 = 8:00–8:35.
    expect(within(dialog).getByText("within 8:00–8:35")).toBeInTheDocument();
  });

  it("says the targets were planned, not defaulted, when a plan exists", async () => {
    const dialog = await openEdit("roast-10");
    expect(
      within(dialog).getByText("High heat tolerance · fruity black · planned"),
    ).toBeInTheDocument();
  });

  it("falls back to the lot's defaults and says so", async () => {
    // Batch 09 has no saved plan; Guatemala Huehue is filed High.
    const dialog = await openEdit("roast-09");
    expect(
      within(dialog).getByText("High heat tolerance · omni · lot default"),
    ).toBeInTheDocument();
  });

  it("flags batch 09's drying past the ±30 s threshold", async () => {
    const dialog = await openEdit("roast-09");
    expect(within(dialog).getByText("+42 s")).toBeInTheDocument();
    expect(within(dialog).getByText("past ±30 s")).toBeInTheDocument();
  });

  it("never flags weight loss, which is a cross-check", async () => {
    const dialog = await openEdit("roast-09");
    expect(within(dialog).getByText("cross-check")).toBeInTheDocument();
  });

  it("moves as the dry end is edited, before anything is saved", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");

    // Anchored: "Dry end temp" is now a sibling field, and /Dry end/ finds
    // both. The accessible name carries the unit, hence the trailing "min".
    const dryEnd = within(dialog).getByLabelText(/^Dry end\s*min$/);
    await user.clear(dryEnd);
    await user.type(dryEnd, "6:00");

    // 360 s against a 5:10 midpoint is +50, well past the threshold.
    expect(await within(dialog).findByText("+50 s")).toBeInTheDocument();
    expect(within(dialog).getByText("past ±30 s")).toBeInTheDocument();
  });
});

describe("the advisor", () => {
  it("shows the rule for the primary outcome", async () => {
    const dialog = await openEdit("roast-10");

    expect(
      within(dialog).getByText("Next roast — one change"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Rule R-00")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Repeat this roast unchanged/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText("R-00 · Rules-based, not a prediction"),
    ).toBeInTheDocument();
  });

  it("swaps to the mechanical variant on a stalled roast", async () => {
    const dialog = await openEdit("roast-09");

    expect(
      within(dialog).getByText("Next roast — fix the mechanics"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Mechanical")).toBeInTheDocument();
    // Batch 09's outcome is Underdeveloped (R-03); the taste rule must not show.
    expect(
      within(dialog).queryByText(/Push development 20 s longer/),
    ).not.toBeInTheDocument();
  });

  it("does not appear on a roast with no cupping outcome", async () => {
    // Batch 12 is READY and unscored.
    const dialog = await openEdit("roast-12");
    expect(
      within(dialog).queryByText(/Next roast/),
    ).not.toBeInTheDocument();
  });

  it("records an accepted suggestion", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");

    await user.click(within(dialog).getByRole("button", { name: "Accept" }));

    await waitFor(() =>
      expect(queryRoast("roast-10")?.advisor?.state).toBe("ACCEPTED"),
    );
    expect(
      await within(dialog).findByText(/Accepted · carried into the next roast/),
    ).toBeInTheDocument();
  });

  it("replaces the actions once settled", async () => {
    // Batch 03's suggestion was accepted in the seed.
    const dialog = await openEdit("roast-03");
    expect(
      within(dialog).queryByRole("button", { name: "Accept" }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Accepted ·/)).toBeInTheDocument();
  });
});

describe("roast execution", () => {
  it("is a manual call, not derived from the drying miss", async () => {
    const user = userEvent.setup();
    // Batch 04 also misses drying (+34 s) but was never marked stalled.
    const dialog = await openEdit("roast-04");
    expect(within(dialog).getByText("+34 s")).toBeInTheDocument();
    expect(
      within(dialog).queryByText("Next roast — fix the mechanics"),
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Stalled" }));
    await waitFor(() =>
      expect(queryRoast("roast-04")?.execution).toBe("STALLED"),
    );
  });
});

describe("the run sheet", () => {
  it("opens from roast details", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");

    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const sheet = await screen.findByRole("dialog", { name: "Kenya Kiambu AA" });
    expect(within(sheet).getByText("Preheat")).toBeInTheDocument();
    expect(within(sheet).getByText("Drop")).toBeInTheDocument();
    expect(
      within(sheet).getByText(
        "Change controls when the condition arrives, not when the clock does.",
      ),
    ).toBeInTheDocument();
  });

  it("names the batch and reads off the saved plan", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");
    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const sheet = await screen.findByRole("dialog", { name: "Kenya Kiambu AA" });
    // Batch 10's plan is High tolerance, Fruity black.
    // Subtitle and provenance share one line now, so match on the parts.
    expect(
      within(sheet).getByText(/Batch 10 · High heat tolerance · fruity black/),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByText(/Derived from the plan/),
    ).toBeInTheDocument();
  });

  it("says so when the roast has no plan", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-09");
    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const sheet = await screen.findByRole("dialog", {
      name: "Guatemala Huehue",
    });
    expect(within(sheet).getByText(/no plan saved/)).toBeInTheDocument();
  });

  it("carries the while-roasting rules", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");
    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const rules = await screen.findByRole("region", { name: "While roasting" });
    expect(within(rules).getAllByRole("listitem")).toHaveLength(6);
  });

  it("closes back to the form", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");
    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const sheet = await screen.findByRole("dialog", { name: "Kenya Kiambu AA" });
    await user.click(within(sheet).getByRole("button", { name: "Close" }));

    expect(
      screen.queryByRole("dialog", { name: "Kenya Kiambu AA" }),
    ).not.toBeInTheDocument();
  });
});

describe("dry end bead temperature", () => {
  it("captures the reading the run sheet has always asked for", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");

    const field = within(dialog).getByLabelText(/^Dry end temp/);
    await user.type(field, "166");
    expect(field).toHaveValue("166");
  });

  it("starts empty on every existing roast, because nobody has measured it", async () => {
    const dialog = await openEdit("roast-10");
    expect(within(dialog).getByLabelText(/^Dry end temp/)).toHaveValue("");
  });

  it("sits between dry end and first crack, in roast order", async () => {
    // The form reads top to bottom as the roast runs, so a reading taken at
    // dry end belongs beside the time it was taken at.
    const dialog = await openEdit("roast-10");
    const order = within(dialog)
      .getAllByRole("textbox")
      .map((input) => input.closest("label")?.textContent ?? "");
    const at = (needle: string) => order.findIndex((t) => t.startsWith(needle));
    expect(at("Dry end temp")).toBeGreaterThan(at("Dry end"));
    expect(at("Dry end temp")).toBeLessThan(at("First crack"));
  });
});
