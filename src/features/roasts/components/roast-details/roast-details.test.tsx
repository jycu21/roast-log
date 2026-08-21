import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";

/**
 * The mobile detail tabs.
 *
 * jsdom applies no breakpoint, so both the tab bar and the desktop stacking
 * exist in the DOM. These assert the tab STATE — aria-selected and the 3px
 * underline utility — rather than visibility, which only CSS decides.
 */
describe("the roast detail tabs", () => {
  it("opens on roast metrics", async () => {
    renderApp("/roasts/roast-10");
    const tabs = await screen.findByRole("tablist", { name: "Roast detail" });

    expect(
      within(tabs).getByRole("tab", { name: "Roast metrics" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      within(tabs).getByRole("tab", { name: "Tasting notes" }),
    ).toHaveAttribute("aria-selected", "false");
  });

  it("marks the active tab with the 3px ink underline", async () => {
    renderApp("/roasts/roast-10");
    const tabs = await screen.findByRole("tablist", { name: "Roast detail" });

    expect(
      within(tabs).getByRole("tab", { name: "Roast metrics" }).className,
    ).toContain("rule-b-tab");
    // The inactive one keeps the same 3px rule, transparent, so the row does
    // not shift by three pixels when the selection moves.
    expect(
      within(tabs).getByRole("tab", { name: "Tasting notes" }).className,
    ).toContain("rule-b-tab-off");
  });

  it("switches to tasting notes on tap", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/roast-10");
    const tabs = await screen.findByRole("tablist", { name: "Roast detail" });

    await user.click(within(tabs).getByRole("tab", { name: "Tasting notes" }));

    expect(
      within(tabs).getByRole("tab", { name: "Tasting notes" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      within(tabs).getByRole("tab", { name: "Roast metrics" }).className,
    ).toContain("rule-b-tab-off");
  });
});
