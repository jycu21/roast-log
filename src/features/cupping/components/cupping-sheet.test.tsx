import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../test/render";
import { queryRoast } from "../../../test/db";
import { BASE_SCORE, cupTotal, newCupValues, snapAttribute } from "../lib/sca-score";

describe("SCA arithmetic", () => {
  it("adds the fixed 30 for uniformity, clean cup and sweetness", () => {
    expect(cupTotal(newCupValues())).toBe(BASE_SCORE + 35);
  });

  it("snaps to the 0.25 grid and clamps at both ends", () => {
    expect(snapAttribute(7.3)).toBe(7.25);
    expect(snapAttribute(7.4)).toBe(7.5);
    expect(snapAttribute(-2)).toBe(0);
    expect(snapAttribute(99)).toBe(10);
  });
});

describe("cupping sheet", () => {
  it("opens with the recorded score, not a blank sheet", async () => {
    // Batch 01 scored 87.00 in the seed. Scoped to the dialog: the same figure
    // is on the row in the table underneath, which stays mounted (§5).
    renderApp("/roasts/roast-01/cupping");
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("87.00")).toBeInTheDocument();
  });

  it("moves an attribute in 0.25 steps and updates the running total", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/roast-12/cupping");

    // Batch 12 is unscored, so the sheet opens at the 5.00 midpoint: 65.00.
    expect(await screen.findByText("65.00")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Increase Body" }));
    expect(await screen.findByText("65.25")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Decrease Body" }));
    await user.click(screen.getByRole("button", { name: "Decrease Body" }));
    expect(await screen.findByText("64.75")).toBeInTheDocument();
  });

  it("records the sheet and flips the roast to cupped", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/roast-12/cupping");
    await screen.findByText("65.00");

    await user.click(screen.getByRole("button", { name: "Increase Flavour" }));
    // A primary outcome is required before the sheet can be saved.
    await user.click(screen.getByRole("button", { name: /Sweet & clear/ }));
    await user.click(screen.getByRole("button", { name: "Save cupping" }));

    await waitFor(() => {
      const roast = queryRoast("roast-12");
      expect(roast?.status).toBe("CUPPED");
      expect(roast?.cupping?.total).toBe(65.25);
    });
  });

  it("adds a tasting note that is not yet in the vocabulary", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/roast-12/cupping");
    await screen.findByText("65.00");

    await user.type(
      screen.getByLabelText("Find a tasting note"),
      "Kumquat",
    );
    await user.click(screen.getByRole("button", { name: /Create/ }));
    await user.click(screen.getByRole("button", { name: /Muted sweetness/ }));
    await user.click(screen.getByRole("button", { name: "Save cupping" }));

    await waitFor(() =>
      expect(queryRoast("roast-12")?.tastingNotes).toContain("Kumquat"),
    );
  });

  it("dismisses back to the roast, not to the table", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasts/roast-01/cupping");
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("87.00");

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/roasts/roast-01"),
    );
  });
});
