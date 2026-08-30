import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./render";

/**
 * The shell.
 *
 * jsdom applies no breakpoint, so the sidebar and the mobile header are both in
 * the DOM on a normal page — which is correct, and is what the `lg:` classes
 * resolve at runtime. What these assert is the part CSS cannot decide: whether
 * the chrome is RENDERED at all, which the design ties to the route, and where
 * each section link goes.
 */
const sidebar = () => screen.queryByRole("complementary", { name: "Sections" });
const drawerTrigger = () =>
  screen.queryByRole("button", { name: "Open navigation" });

describe("the shell", () => {
  it("offers the four sections in the design's order", async () => {
    renderApp("/");
    await screen.findAllByRole("link", { name: "Home" });

    const bar = sidebar();
    expect(bar).not.toBeNull();
    expect(
      Array.from(bar?.querySelectorAll("a") ?? []).map((a) => a.textContent),
    ).toEqual(["Home", "Green lots", "Roast log", "Roasters"]);
  });

  it("keeps the sidebar on each of the four sections", async () => {
    for (const path of ["/", "/roasts", "/green-lots", "/roasters"]) {
      const { unmount } = renderApp(path);
      await screen.findAllByRole("link", { name: "Home" });
      expect(sidebar()).not.toBeNull();
      unmount();
    }
  });

  it("marks the section you are in, including its detail pages", async () => {
    renderApp("/roasts/roast-10");
    await screen.findAllByRole("link", { name: "Home" });
    // Scoped to the sidebar: the page's own back link points at /roasts too,
    // and the router marks that one current as well.
    const current = within(sidebar() as HTMLElement).getByRole("link", {
      current: "page",
    });
    expect(current).toHaveTextContent("Roast log");
  });

  it("keeps the drawer trigger on the roast detail route, which is browsing", async () => {
    renderApp("/roasts/roast-10");
    await screen.findAllByRole("link", { name: "Home" });
    expect(drawerTrigger()).not.toBeNull();
  });

  it("hides the drawer trigger on the forms, which pin their own action bars", async () => {
    for (const path of [
      "/roasts/roast-10/edit",
      "/roasts/roast-12/cupping",
      "/green-lots/lot-kenya-kiambu-aa",
      "/green-lots/new",
    ]) {
      const { unmount } = renderApp(path);
      await screen.findByRole("dialog");
      expect(drawerTrigger()).toBeNull();
      unmount();
    }
  });

  it("closes the drawer once a section is chosen", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.click(await screen.findByRole("button", { name: "Open navigation" }));
    expect(drawerTrigger()).toHaveAttribute("aria-expanded", "true");

    await user.click(screen.getByRole("link", { name: "Roasters" }));
    expect(drawerTrigger()).toHaveAttribute("aria-expanded", "false");
  });
});
