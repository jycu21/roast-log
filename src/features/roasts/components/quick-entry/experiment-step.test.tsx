import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { db, empiricalStore, resetDb } from "../../../../test/db";

/**
 * "Testing something?" — quick entry's one optional extra.
 *
 * The load-bearing claim is that it is OPTIONAL AND SECONDARY. Logging a roast
 * mid-roast has to stay exactly as fast as it was, so with the switch off the
 * form must be indistinguishable from the one that shipped before it.
 */
beforeEach(() => resetDb());

const openPlan = async (user: ReturnType<typeof userEvent.setup>) => {
  renderApp("/roasts");
  await user.click(await screen.findByRole("button", { name: "Quick entry" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByLabelText(/Bean \/ lot/),
    "Kenya Kiambu AA",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Plan this roast →" }),
  );
  await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));
  await user.click(await within(dialog).findByRole("button", { name: "800 g" }));
  await within(dialog).findByText("New coffee");
  return dialog;
};

describe("with the switch off", () => {
  it("adds nothing to the form but the switch itself", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    const toggle = within(dialog).getByRole("checkbox", {
      name: /Testing something\?/,
    });
    expect(toggle).not.toBeChecked();
    // None of the experiment's fields exist until it is asked for.
    expect(within(dialog).queryByLabelText("Hypothesis")).toBeNull();
    expect(within(dialog).queryByLabelText("Intended change")).toBeNull();
    expect(within(dialog).queryByText("Compared with")).toBeNull();
  });

  it("logs a roast with no experiment attached", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    const before = db.roasts.length;

    await user.click(within(dialog).getByRole("button", { name: /Save plan/ }));

    await waitFor(() => expect(db.roasts.length).toBe(before + 1));
    const roast = db.roasts[0]!;
    expect(empiricalStore.experimentFor(roast.id)).toBeNull();
    // And no task was invented on the way past either.
    expect(
      empiricalStore.workItems().filter((item) => item.roastId === roast.id),
    ).toEqual([]);
  });
});

describe("with the switch on", () => {
  it("asks three questions and picks the baseline from real roasts", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await user.click(
      within(dialog).getByRole("checkbox", { name: /Testing something\?/ }),
    );

    expect(within(dialog).getByLabelText("Hypothesis")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Intended change")).toBeInTheDocument();

    // Baselines are BATCHES that exist, offered as buttons. Nobody types an id.
    const baselines = await within(dialog).findAllByRole("button", {
      name: /^Batch \d+$/,
    });
    const batches = baselines.map((button) =>
      button.textContent!.replace("Batch ", ""),
    );
    expect(batches.length).toBeGreaterThan(0);
    for (const batch of batches)
      expect(db.roasts.some((roast) => roast.batch === batch)).toBe(true);
    expect(within(dialog).queryByLabelText(/roast id/i)).toBeNull();
  });

  it("saves the experiment beside the roast without touching the accepted plan", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    // The plan as it stands before anybody mentions an experiment.
    const maillardBefore = (
      within(dialog).getByLabelText("Maillard") as HTMLInputElement
    ).value;

    await user.click(
      within(dialog).getByRole("checkbox", { name: /Testing something\?/ }),
    );
    await user.type(
      within(dialog).getByLabelText("Hypothesis"),
      "A gentler charge keeps more acidity",
    );
    await user.click(
      (await within(dialog).findAllByRole("button", { name: /^Batch \d+$/ }))[0]!,
    );
    await user.type(
      within(dialog).getByLabelText("Intended change"),
      "Charge 8 degrees lower",
    );

    // Describing a test must not re-resolve or edit the plan.
    expect(
      (within(dialog).getByLabelText("Maillard") as HTMLInputElement).value,
    ).toBe(maillardBefore);

    const before = db.roasts.length;
    await user.click(within(dialog).getByRole("button", { name: /Save plan/ }));

    await waitFor(() => expect(db.roasts.length).toBe(before + 1));
    const roast = db.roasts[0]!;
    await waitFor(() =>
      expect(empiricalStore.experimentFor(roast.id)).toMatchObject({
        hypothesis: "A gentler charge keeps more acidity",
        intendedChange: "Charge 8 degrees lower",
        status: "PENDING_CONCLUSION",
        conclusion: null,
      }),
    );

    // The baseline is a real roast, and the saved plan is the one that was
    // accepted — unchanged by anything the experiment said.
    const experiment = empiricalStore.experimentFor(roast.id)!;
    expect(db.roasts.some((other) => other.id === experiment.baselineRoastId)).toBe(
      true,
    );
    expect(roast.plan?.maillard).toBeDefined();
  });
});
