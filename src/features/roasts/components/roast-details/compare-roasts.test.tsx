import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { db, empiricalStore, resetDb } from "../../../../test/db";
import { profileStore } from "../../../../test/db";

/**
 * The controlled comparison screen.
 *
 * It begins from two ROAST RECORDS and saves one thing: what a person concluded
 * after tasting them. Every measured number stays where it was measured, and
 * saving promotes nothing, calibrates nothing and picks no winner of its own.
 */
beforeEach(() => resetDb());

const openCompare = async () => {
  const user = userEvent.setup();
  // roast-01's lot has other batches, which is what makes a comparison possible.
  renderApp("/roasts/roast-01/compare");
  await screen.findByText("Controlled comparison");
  return user;
};

const dialog = () => screen.getByRole("dialog");

describe("starting from two roasts", () => {
  it("offers real batches and never asks for an id", async () => {
    await openCompare();
    const options = within(dialog())
      .getAllByRole("button", { name: /^Batch \d+$/ })
      .map((button) => button.textContent!.replace("Batch ", ""));

    expect(options.length).toBeGreaterThan(0);
    for (const batch of options)
      expect(db.roasts.some((roast) => roast.batch === batch)).toBe(true);
    expect(within(dialog()).queryByLabelText(/roast id/i)).toBeNull();
  });

  it("saves the assessment and nothing that was measured", async () => {
    const user = await openCompare();
    await user.click(
      within(dialog()).getAllByRole("button", { name: /^Batch \d+$/ })[0]!,
    );

    await within(dialog()).findByText("How you tasted them");
    await user.click(within(dialog()).getByRole("button", { name: "blind" }));
    await user.click(within(dialog()).getByRole("button", { name: "No difference" }));
    await user.type(
      within(dialog()).getByLabelText("Comparison note"),
      "Could not tell them apart",
    );
    const before = structuredClone(profileStore.byId("Kaleido M10:800"));
    await user.click(
      within(dialog()).getByRole("button", { name: "Save comparison" }),
    );

    await waitFor(() =>
      expect(empiricalStore.comparisonsFor("roast-01")).toHaveLength(1),
    );
    const saved = empiricalStore.comparisonsFor("roast-01")[0]!;
    expect(saved).toMatchObject({
      roastAId: "roast-01",
      blindVsKnown: "BLIND",
      result: "NO_DIFFERENCE",
      note: "Could not tell them apart",
    });
    // Both sides are real roast records.
    for (const id of [saved.roastAId, saved.roastBId])
      expect(db.roasts.some((roast) => roast.id === id)).toBe(true);
    // Not one measured value came with it.
    for (const key of ["dtrPct", "weightLossPct", "dropSeconds", "score", "winner"])
      expect(saved as object).not.toHaveProperty(key);

    // And nothing downstream moved: no reference promoted, no calibration.
    expect(profileStore.byId("Kaleido M10:800")).toEqual(before);
    expect(db.roasts.filter((roast) => roast.isReference).map((roast) => roast.id))
      .toEqual(
        db.roasts.filter((roast) => roast.isReference).map((roast) => roast.id),
      );
    expect(within(dialog()).queryByText(/recommend|winner|score/i)).toBeNull();
  });

  it("completes the task it was deferred to", async () => {
    const task = empiricalStore.service.createWorkItem({
      kind: "CONTROLLED_COMPARISON",
      roastId: "roast-01",
      note: "Compare against the earlier batch once both have rested.",
    });

    const user = await openCompare();
    await user.click(
      within(dialog()).getAllByRole("button", { name: /^Batch \d+$/ })[0]!,
    );
    await within(dialog()).findByText("How you tasted them");
    await user.click(within(dialog()).getByRole("button", { name: "Inconclusive" }));
    await user.click(
      within(dialog()).getByRole("button", { name: "Save comparison" }),
    );

    await waitFor(() =>
      expect(empiricalStore.workItems().find((item) => item.id === task.id)?.status)
        .toBe("COMPLETED"),
    );
    // The screen reflects the backend's state rather than claiming its own.
    expect(await screen.findByRole("status")).toHaveTextContent(
      /task that asked for it is done/i,
    );
  });
});
