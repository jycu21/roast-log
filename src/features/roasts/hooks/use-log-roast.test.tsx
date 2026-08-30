import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { renderApp } from "../../../test/render";
import { server } from "../../../test/server";
import { queryRoasts } from "../../../test/db";

/**
 * §7 — the cache-consistency work, and the part of it that is easy to get wrong:
 * what happens when the mutation fails.
 *
 * Logging a roast waits for the authoritative REST response. A failed create
 * keeps the modal input and must never add a phantom row.
 */

/** Quick entry is local state on the log, so every test opens it the way a
 *  user does rather than navigating to a URL it no longer has. */
async function openQuickEntry(user: ReturnType<typeof userEvent.setup>) {
  renderApp("/roasts");
  await user.click(await screen.findByRole("button", { name: "Quick entry" }));
  return screen.findByPlaceholderText("Search your green lots…");
}

describe("quick entry's lot picker", () => {
  it("narrows on origin and process, not just the bean name", async () => {
    const user = userEvent.setup();
    const bean = await openQuickEntry(user);

    // Five lots to begin with, then one: "Cauca" is Colombia El Paraiso's
    // origin and appears nowhere in its name.
    await user.type(bean, "cauca");
    const options = await screen.findAllByRole("button", { name: /·/ });
    expect(options).toHaveLength(1);

    await user.click(options[0]!);
    expect(bean).toHaveValue("Colombia El Paraiso");
    // A lot that exists is not a new lot.
    expect(screen.queryByText(/^New lot —/)).not.toBeInTheDocument();
  });

  it("shows the batch the roast is about to be given", async () => {
    const user = userEvent.setup();
    await openQuickEntry(user);
    // Fourteen seeded roasts, so the next one is 15.
    expect(await screen.findByText("Batch 15")).toBeInTheDocument();
  });
});

describe("logging a roast", () => {
  it("adds the roast to the top of the log", async () => {
    const user = userEvent.setup();
    const bean = await openQuickEntry(user);

    await user.type(bean, "Kenya Kiambu AA");
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    // Saving lands on the roast that was just logged, so the assertion about
    // the LOG is made on the log: go back, and the reloaded list has it.
    //
    // Deliberately not asserted on the way past. The reload and the navigation
    // race each other, and a test that catches the count mid-flight passes or
    // fails on which one wins rather than on whether the row was added.
    await user.click(await screen.findByRole("link", { name: /Back to the log/ }));
    await screen.findByText("15 / 15 roasts");
    expect(
      screen.getAllByRole("link", { name: /Kenya Kiambu AA/ })[0],
    ).toHaveTextContent("15");

    const lot = queryRoasts({ first: 1 }).edges[0]?.node.greenLot;
    expect(lot?.name).toBe("Kenya Kiambu AA");
    // Quick entry logs no weight, so the lot is untouched: 15000 opening, less
    // the three seeded roasts at 600 g. Green is consumed when the charge
    // weight is entered in the edit form, and only then.
    expect(lot?.remainingGrams).toBe(15000 - 600 * 3);
  });

  it("creates the lot when the bean is one you have never roasted", async () => {
    const user = userEvent.setup();
    const bean = await openQuickEntry(user);

    await user.type(bean, "Rwanda Nyamasheke");
    expect(screen.getByText(/^New lot —/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Appears in both the table row and the selected-roast pane now.
    expect((await screen.findAllByText("Rwanda Nyamasheke")).length).toBeGreaterThan(0);
  });

  it("does not add a row when the REST create fails", async () => {
    server.use(
      http.post("/api/roasts", () =>
        HttpResponse.json(
          { error: { code: "INVALID_ACTION", message: "Green stock is short for that lot." } },
          { status: 422 },
        ),
      ),
    );

    const user = userEvent.setup();
    const bean = await openQuickEntry(user);

    await user.type(bean, "Kenya Kiambu AA");
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    // The failure is shown, not swallowed — the error link deliberately does
    // not absorb it.
    expect(
      await screen.findByText("Green stock is short for that lot."),
    ).toBeInTheDocument();

    // The modal stays open so the entry is not lost, with no phantom row.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Kenya Kiambu AA"),
    ).toBeInTheDocument();
    expect(queryRoasts({ first: 1 }).unfilteredCount).toBe(14);
  });
});
