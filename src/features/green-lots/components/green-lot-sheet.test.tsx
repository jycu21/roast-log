import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../test/render";
import { restLot } from "../../../test/db";

/**
 * The lot sheet's process field.
 *
 * It replaced a `<datalist>`, and the reason is behavioural rather than
 * cosmetic: a datalist cannot say "this word is new". These tests pin the two
 * things that distinction buys — an explicit create affordance, and Enter
 * resolving to an existing process rather than silently minting a duplicate.
 */

async function openLotSheet(user: ReturnType<typeof userEvent.setup>) {
  const { router } = renderApp("/green-lots");
  await user.click(await screen.findByText("Kenya Kiambu AA"));
  await screen.findByRole("dialog");
  return { router };
}

const processField = () =>
  screen.getByLabelText("Search or type a new process");

describe("the lot sheet's process field", () => {
  it("offers to create a process that is not in the vocabulary", async () => {
    const user = userEvent.setup();
    await openLotSheet(user);

    await user.type(processField(), "Wet hulled");

    const create = screen.getByRole("button", {
      name: 'Create "Wet hulled"',
    });
    await user.click(create);

    // It becomes the selected chip, and the box clears ready for the next edit.
    expect(
      screen.getByRole("button", { name: "Wet hulled" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(processField()).toHaveValue("");
  });

  it("does not offer to create one that already exists", async () => {
    const user = userEvent.setup();
    await openLotSheet(user);

    await user.type(processField(), "washed");

    expect(screen.queryByRole("button", { name: /^Create/ })).toBeNull();
  });

  it("picks the match on Enter rather than submitting the form", async () => {
    const user = userEvent.setup();
    await openLotSheet(user);

    await user.type(processField(), "natur{Enter}");

    expect(screen.getByRole("button", { name: "Natural" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Enter picked a process; it did not save and close the sheet.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("the lot sheet", () => {
  it("jumps to the log filtered to the lot", async () => {
    const user = userEvent.setup();
    const { router } = await openLotSheet(user);

    await user.click(screen.getByRole("button", { name: "See its roasts →" }));

    await waitFor(() =>
      expect(router.state.location.search).toEqual({ q: "Kenya Kiambu AA" }),
    );
    expect(await screen.findByText("3 / 14 roasts shown")).toBeInTheDocument();
  });

  it("will not save a lot with no name", async () => {
    const user = userEvent.setup();
    await openLotSheet(user);

    const dialog = screen.getByRole("dialog");
    await user.clear(within(dialog).getByDisplayValue("Kenya Kiambu AA"));

    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });
});

/**
 * Measured properties and the heat-tolerance filing.
 *
 * Kenya Kiambu AA is seeded at 842 g/L, 10.4 % and High tolerance at High
 * confidence, so these read straight off the design's own lot table.
 */
describe("the lot sheet's measured properties", () => {



  it("keeps an unmeasured lot unmeasured rather than recording a zero", async () => {
    const user = userEvent.setup();
    await openLotSheet(user);

    await user.clear(screen.getByLabelText(/Moisture/));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    // Read back from the store the PLANNER reads, not from the form: a blank
    // box means the plan has no moisture for this lot, and 0 would be a real
    // (and absurd) reading.
    await waitFor(() => {
      expect(restLot("lot-kenya-kiambu-aa")?.lot.moisturePct).toBeNull();
    });
  });

});
