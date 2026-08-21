import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderApp } from "./render";

/**
 * The mobile shell.
 *
 * jsdom applies no breakpoint, so the top strip and the bottom bar are both in
 * the DOM on a normal page — which is correct, and is what the `lg:` classes
 * resolve at runtime. What these assert is the part CSS cannot decide: whether
 * the bottom bar is RENDERED at all, which the design ties to the route
 * (`showTabs`).
 */
const tabBar = () => screen.queryByRole("navigation", { name: "Sections" });

describe("the mobile tab bar", () => {
  it("is present on each of the four sections", async () => {
    for (const path of ["/worklist", "/roasts", "/green-lots", "/roasters"]) {
      const { unmount } = renderApp(path);
      await screen.findAllByRole("link", { name: "Todo" });
      expect(tabBar()).not.toBeNull();
      unmount();
    }
  });

  it("stays on the roast detail route, which is browsing rather than a task", async () => {
    renderApp("/roasts/roast-10");
    await screen.findAllByRole("link", { name: "Todo" });
    expect(tabBar()).not.toBeNull();
  });

  it("is hidden on the forms, which pin their own action bars", async () => {
    for (const path of [
      "/roasts/roast-10/edit",
      "/roasts/roast-12/cupping",
      "/green-lots/lot-kenya-kiambu-aa",
      "/green-lots/new",
    ]) {
      const { unmount } = renderApp(path);
      await screen.findByRole("dialog");
      expect(tabBar()).toBeNull();
      unmount();
    }
  });

  it("offers the four sections in the design's order", async () => {
    renderApp("/worklist");
    await screen.findAllByRole("link", { name: "Todo" });
    const bar = tabBar();
    expect(bar).not.toBeNull();
    expect(
      Array.from(bar?.querySelectorAll("a") ?? []).map((a) => a.textContent),
    ).toEqual(["Todo", "Roast log", "Green lots", "Roasters"]);
  });
});
