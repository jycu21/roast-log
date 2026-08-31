import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { resetDb } from "../../../../test/db";

/**
 * Switching batch size in the plan step.
 *
 * Selecting a profile runs two round trips — the full profile, then the plan
 * resolved against it — and the screen has to stay still across both. It did
 * not: the "where this plan comes from" section unmounted, the charge chips
 * became a sentence, six phase rows became text, and the heading flipped to
 * "no batch profile chosen yet", all for a frame or two. That read as the
 * dialog flickering every time the roaster clicked between 500 g and 1000 g.
 *
 * What must NOT be fixed by keeping the old numbers on screen: a plan resolved
 * against 600 g under a 1000 g heading is worse than a flicker. The values
 * clear immediately; only the LAYOUT holds still.
 */
beforeEach(() => resetDb());

const openPlanStep = async () => {
  const user = userEvent.setup();
  renderApp("/roasts");

  await user.click(await screen.findByRole("button", { name: /^quick entry$/i }));
  const bean = await screen.findByPlaceholderText(/search your green lots/i);
  await user.type(bean, "Brazil");
  const option = await screen.findByRole("button", { name: /Brazil/ });
  await user.click(option);
  await user.click(screen.getByRole("button", { name: /plan this roast/i }));

  await screen.findByText(/machine and batch size/i);
  return user;
};

const batchButton = (grams: number) =>
  screen.getByRole("button", { name: `${grams} g` });

describe("switching batch size", () => {
  it("keeps the planning section on screen throughout", async () => {
    const user = await openPlanStep();
    await user.click(batchButton(600));
    await waitFor(() =>
      expect(screen.getByText(/where this plan comes from/i)).toBeInTheDocument(),
    );

    // The moment the next size is clicked, and every moment after it.
    await user.click(batchButton(1000));
    expect(screen.getByText(/where this plan comes from/i)).toBeInTheDocument();

    await waitFor(() =>
      expect(screen.getByText(/New coffee|Same lot|Needs choice/)).toBeInTheDocument(),
    );
    expect(screen.getByText(/where this plan comes from/i)).toBeInTheDocument();
  });

  it("never flips the heading back to 'no batch profile chosen yet'", async () => {
    const user = await openPlanStep();
    await user.click(batchButton(600));
    await waitFor(() => expect(screen.getByText(/600 g on/)).toBeInTheDocument());

    await user.click(batchButton(1000));
    // Straight to the new size — the summary is already in hand, so there is
    // no reason to wait on the profile fetch to say which one is selected.
    expect(screen.getByText(/1000 g on/)).toBeInTheDocument();
    expect(
      screen.queryByText(/no batch profile chosen yet/i),
    ).not.toBeInTheDocument();
  });

  it("says it is resolving rather than going blank", async () => {
    const user = await openPlanStep();
    await user.click(batchButton(600));
    await waitFor(() => expect(screen.getByText(/600 g on/)).toBeInTheDocument());

    await user.click(batchButton(1000));
    // Something is always being said in that section.
    const section = screen
      .getByText(/where this plan comes from/i)
      .closest("section")!;
    expect(section.textContent?.trim().length).toBeGreaterThan(
      "Where this plan comes from".length,
    );
  });

  it("carries no number over from the profile just deselected", async () => {
    const user = await openPlanStep();
    await user.click(batchButton(600));
    await waitFor(() => expect(screen.getByText(/600 g on/)).toBeInTheDocument());

    await user.click(batchButton(1000));

    // Holding the LAYOUT still must not mean holding the VALUES. Every phase
    // input is empty the instant the profile changes — a charge resolved
    // against 600 g sitting under a 1000 g heading is worse than any flicker.
    // (The phase inputs are the labelled ones; the bean box is on the step
    // before this and carries no aria-label.)
    for (const box of screen.queryAllByRole("textbox")) {
      if (box.getAttribute("aria-label"))
        expect((box as HTMLInputElement).value).toBe("");
    }
    expect(screen.getByText(/1000 g on/)).toBeInTheDocument();
  });

  it("survives clicking through every size in a row", async () => {
    const user = await openPlanStep();
    for (const grams of [500, 600, 700, 800, 900, 1000]) {
      await user.click(batchButton(grams));
      expect(screen.getByText(/where this plan comes from/i)).toBeInTheDocument();
      expect(screen.getByText(new RegExp(`${grams} g on`))).toBeInTheDocument();
    }
    await waitFor(() =>
      expect(screen.getByText(/New coffee|Same lot|Needs choice/)).toBeInTheDocument(),
    );
  });
});
