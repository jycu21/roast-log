import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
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

describe("the run sheet from the pane", () => {
  it("is one click from the roast, without opening the edit form", async () => {
    const user = userEvent.setup();
    renderApp("/roasts/roast-10");

    await user.click(await screen.findByRole("link", { name: "Run sheet" }));

    // Anchor on the content, not the dialog: the pending state is a dialog
    // too, so findByRole resolves against it before the query lands.
    expect(await screen.findByText("Preheat")).toBeInTheDocument();
    // Crucially not the form.
    expect(screen.queryByRole("button", { name: /Save as ready/ })).toBeNull();
  });

  it("has its own URL, so a refresh keeps it", async () => {
    renderApp("/roasts/roast-10/run-sheet");
    const preheat = await screen.findByText("Preheat");
    const sheet = preheat.closest('[role="dialog"]') as HTMLElement;
    // Scoped: "Drop" is also a metric label in the pane behind.
    expect(within(sheet).getByText("Drop")).toBeInTheDocument();
  });

  it("closes back to the roast", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasts/roast-10/run-sheet");
    const preheat = await screen.findByText("Preheat");
    const sheet = preheat.closest('[role="dialog"]') as HTMLElement;

    await user.click(within(sheet).getByRole("button", { name: "Close" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/roasts/roast-10"),
    );
  });
});
