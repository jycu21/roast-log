import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { resetDb } from "../../../../test/db";

/**
 * "Why this plan?" through the real dialog.
 *
 * The claims worth proving are about restraint: that it is shut unless asked
 * for, that it reads the returned decision rather than recomputing one, and
 * that nothing inside it implies a coffee's process changed the plan when the
 * decision says it did not.
 */
beforeEach(() => resetDb());

const openPlan = async (grams = "800 g") => {
  const user = userEvent.setup();
  renderApp("/roasts");
  await user.click(await screen.findByRole("button", { name: /^quick entry$/i }));
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByPlaceholderText(/search your green lots/i),
    "Brazil",
  );
  await user.click(await within(dialog).findByRole("button", { name: /Brazil/ }));
  await user.click(within(dialog).getByRole("button", { name: /plan this roast/i }));
  await within(dialog).findByText(/machine and batch size/i);
  await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));
  await user.click(await within(dialog).findByRole("button", { name: grams }));
  return { user, dialog };
};

describe("the disclosure", () => {
  it("is collapsed by default", async () => {
    const { dialog } = await openPlan();
    const summary = await within(dialog).findByText(/why this plan\?/i);
    const details = summary.closest("details")!;
    // The normal path is choose, glance, roast. Nobody at a machine needs the
    // reasoning unless they ask for it.
    expect(details.open).toBe(false);
  });

  it("opens on request and names the machine and batch", async () => {
    const { user, dialog } = await openPlan();
    await user.click(await within(dialog).findByText(/why this plan\?/i));
    expect(
      await within(dialog).findByText(/Kaleido M10 · 800 g/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Starting profile|Calibrated profile/),
    ).toBeInTheDocument();
  });
});

describe("what it says about the coffee", () => {
  it("names the measured values that actually moved the decision", async () => {
    const { user, dialog } = await openPlan();
    await user.click(await within(dialog).findByText(/why this plan\?/i));

    const coffee = (await within(dialog).findByText("Coffee")).closest(
      "section",
    )!;
    expect(coffee.textContent).toMatch(/Density|Moisture|No measured property/);
  });

  /**
   * The honesty requirement. Process, morphology and variety are recorded, and
   * the plan does not read them — so the panel must not let them look causal.
   */
  it("labels context-only features as unused", async () => {
    const { user, dialog } = await openPlan();
    await user.click(await within(dialog).findByText(/why this plan\?/i));
    const coffee = (await within(dialog).findByText("Coffee")).closest(
      "section",
    )!;

    const context = within(coffee).queryByText(/recorded as context/i);
    if (context)
      expect(context.textContent).toMatch(/not used automatically yet/i);

    // Whatever it says, it never claims a process changed anything.
    expect(coffee.textContent).not.toMatch(
      /washed (affected|changed|set)|natural (affected|changed|set)/i,
    );
  });
});

describe("what it says about history", () => {
  it("reports the returned decision rather than a second opinion", async () => {
    const { user, dialog } = await openPlan();
    await user.click(await within(dialog).findByText(/why this plan\?/i));
    const history = (await within(dialog).findByText("History")).closest(
      "section",
    )!;
    expect(history.textContent).toMatch(
      /No same-profile history changed this plan|Copied from Roast|were checked|was checked|moved the/i,
    );
  });
});

describe("what it says about the numbers", () => {
  it("names each source in plain words", async () => {
    const { user, dialog } = await openPlan();
    await user.click(await within(dialog).findByText(/why this plan\?/i));
    const sources = (
      await within(dialog).findByText(/where the numbers come from/i)
    ).closest("section")!;

    // The enum is how the engine records provenance; this is how it is said.
    expect(sources.textContent).not.toMatch(/STARTING_GUESS|MACHINE_DEFAULT/);
    expect(sources.textContent).toMatch(
      /Starting guess|Machine default|Copied from a roast|Calculated|Measured|Adjusted/,
    );
  });

  /**
   * CALCULATED IS NOT VALIDATED. Arithmetic on two guesses prints to one
   * decimal place and is not one degree more trustworthy for it.
   */
  it("never dresses arithmetic as evidence", async () => {
    const { user, dialog } = await openPlan();
    await user.click(await within(dialog).findByText(/why this plan\?/i));
    const sources = (
      await within(dialog).findByText(/where the numbers come from/i)
    ).closest("section")!;

    expect(sources.textContent).not.toMatch(/verified|validated|confirmed|✓/i);
    if (/Calculated/.test(sources.textContent ?? ""))
      expect(sources.textContent).toMatch(/not measured/i);
  });

  it("exposes none of the engine's own vocabulary", async () => {
    const { user, dialog } = await openPlan();
    await user.click(await within(dialog).findByText(/why this plan\?/i));
    const panel = (await within(dialog).findByText(/why this plan\?/i)).closest(
      "details",
    )!;
    for (const jargon of [
      "Gate 1",
      "Gate 2",
      "heuristic policy",
      "discriminator",
      "GREEN_RULE",
      "voter",
      "electorate",
      "provenance",
    ])
      expect(panel.textContent).not.toContain(jargon);
  });
});

describe("the starting-guess banner", () => {
  it("appears once, not on every row", async () => {
    const { dialog } = await openPlan();
    await waitFor(() =>
      expect(within(dialog).getByText("New coffee")).toBeInTheDocument(),
    );

    const banners = within(dialog).queryAllByText(/has not been validated yet/i);
    expect(banners.length).toBeLessThanOrEqual(1);

    // Per-row source detail is allowed — but only INSIDE the collapsed
    // disclosure, which is where §5 puts it. On the default surface the caveat
    // is said once, or the four words become wallpaper.
    const onDefaultSurface = within(dialog)
      .queryAllByText(/^Starting guess$/)
      .filter((node) => node.closest("details") === null);
    expect(onDefaultSurface).toHaveLength(banners.length);
  });
});

describe("the plan basis", () => {
  it("is stated in the operator's words, at a glance", async () => {
    const { dialog } = await openPlan();
    const basis = await within(dialog).findByText("New coffee");
    expect(basis.parentElement?.textContent).toMatch(
      /Starting plan from this batch profile/,
    );
  });

  it("clears when the profile changes", async () => {
    const { user, dialog } = await openPlan("800 g");
    await within(dialog).findByText("New coffee");

    await user.click(within(dialog).getByRole("button", { name: "1000 g" }));
    // No stale 800 g explanation may survive the switch.
    await waitFor(() =>
      expect(within(dialog).getByText(/1000 g on/)).toBeInTheDocument(),
    );
    expect(within(dialog).queryByText(/800 g on/)).toBeNull();
  });
});
