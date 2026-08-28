import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../test/render";
import { empiricalStore, queryRoast, restRoastDetail } from "../../../test/db";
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

  /**
   * The two decisions the PLANNER reads.
   *
   * They are the reason this sheet writes to the durable store: an approval
   * that lands anywhere else is an approval the next plan of this coffee will
   * never see.
   */
  it("records what the operator ticked, and only that", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/roast-12/cupping");
    await screen.findByText("65.00");

    await user.click(screen.getByRole("button", { name: /Sweet & clear/ }));
    await user.click(screen.getByRole("checkbox", { name: "Worth repeating" }));
    await user.click(
      screen.getByRole("checkbox", { name: "Use as the reference for this coffee" }),
    );
    await user.click(screen.getByRole("button", { name: "Save cupping" }));

    await waitFor(() => {
      const roast = restRoastDetail("roast-12")!;
      expect(roast.cuppingVerdict).toBe("APPROVED");
      expect(roast.isReference).toBe(true);
    });
    // The same decision, in the operator's own sensory record.
    expect(empiricalStore.reviewFor("roast-12").outcome?.preference).toMatchObject({
      approvedForRepeat: true,
      preferredReference: true,
      // Never asked on this sheet, so never answered.
      preference: null,
      targetFit: null,
    });
  });

  it("approves nothing when nobody ticked anything", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/roast-12/cupping");
    await screen.findByText("65.00");

    // The outcome that used to mean "approved", and a good score with it.
    await user.click(screen.getByRole("button", { name: /Sweet & clear/ }));
    await user.click(screen.getByRole("button", { name: "Increase Flavour" }));
    await user.click(screen.getByRole("button", { name: "Save cupping" }));

    await waitFor(() => expect(restRoastDetail("roast-12")?.status).toBe("CUPPED"));
    const roast = restRoastDetail("roast-12")!;
    expect(roast.cuppingVerdict).toBe("NOT_YET_CUPPED");
    expect(roast.isReference).toBe(false);
    expect(empiricalStore.reviewFor("roast-12").outcome?.preference).toBeNull();
  });

  it("will not leave a rejected roast as the reference", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/roast-12/cupping");
    await screen.findByText("65.00");

    await user.click(screen.getByRole("button", { name: /Muted sweetness/ }));
    await user.click(screen.getByRole("checkbox", { name: "Worth repeating" }));
    await user.click(
      screen.getByRole("checkbox", { name: "Use as the reference for this coffee" }),
    );
    // Changed their mind about the roast; the reference tick goes with it.
    await user.click(screen.getByRole("checkbox", { name: "Worth repeating" }));
    expect(
      screen.getByRole("checkbox", { name: "Use as the reference for this coffee" }),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Save cupping" }));
    await waitFor(() =>
      expect(restRoastDetail("roast-12")?.cuppingVerdict).toBe("REJECTED"),
    );
    expect(restRoastDetail("roast-12")?.isReference).toBe(false);
  });

  it("moves the reference off the batch that held it", async () => {
    const user = userEvent.setup();
    // Batch 10 is the seeded reference for this lot; 05 is another batch of it.
    expect(restRoastDetail("roast-10")?.isReference).toBe(true);
    renderApp("/roasts/roast-05/cupping");
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: /Sweet & clear/ }));
    await user.click(screen.getByRole("checkbox", { name: "Worth repeating" }));
    await user.click(
      screen.getByRole("checkbox", { name: "Use as the reference for this coffee" }),
    );
    await user.click(screen.getByRole("button", { name: "Save cupping" }));

    await waitFor(() => expect(restRoastDetail("roast-05")?.isReference).toBe(true));
    // One reference per coffee. Two would make the next plan depend on row order.
    expect(restRoastDetail("roast-10")?.isReference).toBe(false);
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
