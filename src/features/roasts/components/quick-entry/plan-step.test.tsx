import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { db } from "../../../../test/db";

/**
 * The plan step — quick entry's optional second screen.
 *
 * The load-bearing behaviour is that Skip and Save are equals: a roast logged
 * mid-roast must be able to leave the form without a plan.
 */
const openQuickEntry = async (user: ReturnType<typeof userEvent.setup>) => {
  renderApp("/roasts");
  await user.click(await screen.findByRole("button", { name: /Log roast/ }));
  return screen.findByRole("dialog");
};

const openPlan = async (user: ReturnType<typeof userEvent.setup>) => {
  const dialog = await openQuickEntry(user);
  await user.type(
    within(dialog).getByLabelText(/Bean \/ lot/),
    "Kenya Kiambu AA",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Plan the roast →" }),
  );
  return dialog;
};

describe("the plan step", () => {
  it("is reachable from quick entry as a third action", async () => {
    const user = userEvent.setup();
    const dialog = await openQuickEntry(user);

    // All three sit side by side; planning never blocks saving.
    for (const name of ["Cancel", "Save draft", "Plan the roast →"]) {
      expect(within(dialog).getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("opens on the lot's filed tolerance", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    // Kenya Kiambu AA is filed High at High confidence.
    expect(
      within(dialog).getByText(/High from the lot · confidence high/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "213°" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("derives the first crack window from drying + Maillard", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    // High drying 5:00–5:20 + omni Maillard 3:05–3:25 = 8:05–8:45.
    const firstCrack = within(dialog).getByText("8:05–8:45");
    expect(firstCrack).toBeInTheDocument();
    // Derived rows are text, not inputs — there is nothing to type into.
    expect(firstCrack.tagName).not.toBe("INPUT");
  });

  it("moves the derived window when Maillard is edited", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    const maillard = within(dialog).getByLabelText("Maillard");
    await user.clear(maillard);
    await user.type(maillard, "3:30–3:30");

    expect(await within(dialog).findByText("8:30–8:50")).toBeInTheDocument();
  });

  it("lets the tolerance chips reset charge and drying", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await user.click(within(dialog).getByRole("button", { name: "209°" }));

    expect(within(dialog).getByLabelText("Charge")).toHaveValue("208–210");
    expect(within(dialog).getByLabelText("Drying")).toHaveValue("5:30–5:50");
  });

  it("lets the cup goal reset Maillard, development and ΔBT", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await user.click(within(dialog).getByRole("button", { name: "Milk" }));

    expect(within(dialog).getByLabelText("Maillard")).toHaveValue("3:20–3:40");
    expect(within(dialog).getByLabelText("Development")).toHaveValue(
      "1:25–1:35",
    );
    expect(within(dialog).getByText("+7–8")).toBeInTheDocument();
  });

  it("keeps the charge alone when only the goal changes", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await user.click(within(dialog).getByRole("button", { name: "Clarity" }));
    // Charge belongs to tolerance, not to the goal.
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("212–214");
  });

  it("says the plan is low confidence, always", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    expect(
      within(dialog).getByText("low confidence until more roasts are logged"),
    ).toBeInTheDocument();
  });

  it("saves the roast with no plan when the plan is skipped", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    const before = db.roasts.length;

    await user.click(
      within(dialog).getByRole("button", { name: "Skip the plan" }),
    );

    await waitFor(() => expect(db.roasts.length).toBe(before + 1));
    const logged = db.roasts.find((r) => r.batch === "15");
    expect(logged?.plan).toBeNull();
  });

  it("saves the plan alongside the roast", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await user.click(within(dialog).getByRole("button", { name: "Milk" }));
    await user.click(
      within(dialog).getByRole("button", { name: /Save plan/ }),
    );

    await waitFor(() => {
      const logged = db.roasts.find((r) => r.batch === "15");
      expect(logged?.plan?.cupGoal).toBe("MILK");
      expect(logged?.plan?.heatTolerance).toBe("HIGH");
      expect(logged?.plan?.drying).toEqual({ low: "5:00", high: "5:20" });
    });
  });

  it("goes back to the bean step without losing the roast", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await user.click(within(dialog).getByRole("button", { name: "← Bean" }));

    expect(
      within(dialog).getByLabelText(/Bean \/ lot/),
    ).toHaveValue("Kenya Kiambu AA");
  });
});
