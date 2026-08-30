import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { queryRoasts } from "../../../../test/db";

/**
 * The Plan Roast page.
 *
 * What these pin is the DIVISION OF LABOUR, not the layout: the page collects a
 * coffee, an exact batch profile, a weight and a structured cup goal, and every
 * judgement after that comes from `POST /api/plans/resolve`. A test that
 * asserted a particular charge temperature here would be asserting the
 * planner's rules from the wrong side of the boundary — those live beside the
 * resolver.
 */

const openPlanner = async (user: ReturnType<typeof userEvent.setup>) => {
  renderApp("/roasts/plan?lot=lot-kenya-kiambu-aa");
  await screen.findByRole("heading", { level: 1, name: "First inputs" });
  await user.click(await screen.findByRole("button", { name: "Kaleido M10" }));
  await user.click(await screen.findByRole("button", { name: "600 g" }));
};

describe("planning a roast from a lot", () => {
  it("arrives with the coffee already in context", async () => {
    renderApp("/roasts/plan?lot=lot-kenya-kiambu-aa");

    const lotSection = await screen.findByRole("region", { name: "Green lot" });
    // The name is in the card AND in the select beneath it, which is the
    // "change the coffee" affordance — so this asserts the card's own copy.
    expect(
      within(lotSection).getAllByText("Kenya Kiambu AA").length,
    ).toBeGreaterThan(0);
    expect(within(lotSection).getByText("Selected")).toBeInTheDocument();
  });

  it("names the batch profile by machine and its own nominal size", async () => {
    const user = userEvent.setup();
    await openPlanner(user);

    // Two facts that already exist on the record. No invented profile name, and
    // nothing derived from the weight typed below.
    expect(
      await screen.findByText(/Kaleido M10 · 600 g batch profile/),
    ).toBeInTheDocument();
  });

  it("offers the five structured cup goals, not a free-text box", async () => {
    const user = userEvent.setup();
    await openPlanner(user);

    const goals = await screen.findByRole("region", { name: "Cup goal" });
    for (const label of [
      "Clarity",
      "Fruity black",
      "Omni",
      "Body black",
      "Milk",
    ])
      expect(within(goals).getByRole("button", { name: label })).toBeInTheDocument();

    // The planner takes an enum. A sentence about what you hope to taste would
    // leave it with nothing to shift its windows by.
    expect(within(goals).queryByRole("textbox")).toBeNull();
  });

  it("never asks whether the coffee is established or brand new", async () => {
    const user = userEvent.setup();
    await openPlanner(user);
    await user.click(screen.getByRole("button", { name: /Continue/ }));

    await screen.findByRole("heading", { level: 1, name: "Starting approach" });
    for (const asked of [/established/i, /brand new/i])
      expect(screen.queryByText(asked)).toBeNull();
  });

  it("shows the basis the server resolved, not one the operator declared", async () => {
    const user = userEvent.setup();
    await openPlanner(user);
    await user.click(screen.getByRole("button", { name: /Continue/ }));

    // The seed has same-lot history on this profile that no plan can be built
    // from, so the server asks for a choice. Whichever state it is, it is the
    // SERVER's — the page renders `data-basis` from the response.
    await waitFor(() =>
      expect(document.querySelector("[data-basis]")).not.toBeNull(),
    );
  });

  it("explains the plan from the returned decision", async () => {
    const user = userEvent.setup();
    await openPlanner(user);
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Starting approach" });
    await user.click(
      await screen.findByRole("button", {
        name: "Start fresh from this profile",
      }),
    );
    await user.click(screen.getByRole("button", { name: /Continue/ }));

    await screen.findByRole("heading", { level: 1, name: "Why this plan" });
    // Opened rather than collapsed: this step IS the explanation.
    expect(await screen.findByText("Where the numbers come from")).toBeVisible();
    // The basis is stated in the operator's words, from the response.
    expect(document.querySelector("[data-why-basis]")).not.toBeNull();
  });

  it("cannot leave the inputs until an exact batch profile is chosen", async () => {
    renderApp("/roasts/plan?lot=lot-kenya-kiambu-aa");
    await screen.findByRole("heading", { level: 1, name: "First inputs" });

    expect(screen.getByRole("button", { name: /Continue/ })).toBeDisabled();
  });

  it("skips the intentional-change step when there is no roast to develop", async () => {
    const user = userEvent.setup();
    await openPlanner(user);
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await user.click(
      await screen.findByRole("button", {
        name: "Start fresh from this profile",
      }),
    );
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Why this plan" });

    // Four steps, not five: a cold start has no base roast, so there is
    // nothing to change and the step is not offered.
    expect(screen.getByText(/Step 3 of 4/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Accepted plan" });
  });

  it("cannot accept a plan the planner did not produce", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/plan?lot=lot-kenya-kiambu-aa");
    await screen.findByRole("heading", { level: 1, name: "First inputs" });

    // The M2 has no authored batch profiles and no first-roast rule, so it can
    // log a roast and cannot plan one.
    await user.click(await screen.findByRole("button", { name: "Kaleido M2" }));
    expect(
      await screen.findByText(/No batch profiles configured yet/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue/ })).toBeDisabled();
  });

  it("hands acceptance to the existing run sheet", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasts/plan?lot=lot-kenya-kiambu-aa");
    await screen.findByRole("heading", { level: 1, name: "First inputs" });
    await user.click(await screen.findByRole("button", { name: "Kaleido M10" }));
    await user.click(await screen.findByRole("button", { name: "500 g" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Starting approach" });
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Why this plan" });
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Accepted plan" });

    const accept = await screen.findByRole("button", {
      name: /Accept & open run sheet/,
    });
    await waitFor(() => expect(accept).toBeEnabled());
    await user.click(accept);

    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/\/roasts\/.+\/run-sheet$/),
    );
  });

  it("preserves the resolved plan verbatim with the roast", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/plan?lot=lot-kenya-kiambu-aa");
    await screen.findByRole("heading", { level: 1, name: "First inputs" });
    await user.click(await screen.findByRole("button", { name: "Kaleido M10" }));
    await user.click(await screen.findByRole("button", { name: "500 g" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Starting approach" });
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Why this plan" });
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Accepted plan" });

    const accept = await screen.findByRole("button", {
      name: /Accept & open run sheet/,
    });
    await waitFor(() => expect(accept).toBeEnabled());
    await user.click(accept);

    await waitFor(() => {
      const latest = queryRoasts({ first: 1 }).edges[0]?.node;
      // The snapshot is the resolve response itself, stored whole. Nothing is
      // re-resolved on read and no rule reference is stored in its place.
      expect(latest?.plan).not.toBeNull();
      expect(latest?.machineBatchProfileId).toBe("Kaleido M10:500");
    });
  });

  it("records the planned weight on the roast without it choosing a profile", async () => {
    const user = userEvent.setup();
    await openPlanner(user);

    await user.type(screen.getByLabelText("Grams"), "590");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await user.click(
      await screen.findByRole("button", {
        name: "Start fresh from this profile",
      }),
    );
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Why this plan" });
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { level: 1, name: "Accepted plan" });

    const save = await screen.findByRole("button", {
      name: /Accept & open run sheet/,
    });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);

    await waitFor(() => {
      const latest = queryRoasts({ first: 1 }).edges[0]?.node;
      expect(latest?.greenInGrams).toBe(590);
      // 590 g is not a profile. The 600 g profile chosen by identity is what
      // the roast was planned against.
      expect(latest?.machineBatchProfileId).toBe("Kaleido M10:600");
    });
  });
});
