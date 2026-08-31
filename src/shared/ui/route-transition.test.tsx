import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderApp } from "../../test/render";
import { routeViewTransition } from "./route-transition";

afterEach(() => vi.unstubAllGlobals());

const transitionTypes = (
  from: string,
  to: string,
  pathChanged = true,
) => {
  if (typeof routeViewTransition.types !== "function")
    throw new Error("Route transition types must be derived from the route change.");
  return routeViewTransition.types({
    fromLocation: { pathname: from } as never,
    toLocation: { pathname: to } as never,
    pathChanged,
  });
};

describe("the shared route transition", () => {
  it("renders routed pages immediately without the old loading curtain", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const { router } = renderApp("/roasts");

    expect(screen.queryByText("Loading")).not.toBeInTheDocument();

    await act(async () => {
      await router.navigate({ to: "/green-lots" });
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Green lots" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();
  });

  it("marks collection-to-detail as forward and detail-to-collection as back", () => {
    expect(transitionTypes("/green-lots", "/green-lots/lot-1")).toEqual([
      "route-forward",
    ]);
    expect(transitionTypes("/green-lots/lot-1", "/green-lots")).toEqual([
      "route-back",
    ]);
  });

  it("leaves wide Roast Log row selection to the fixed-panel transition", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: true,
    } as MediaQueryList));

    expect(transitionTypes("/roasts/roast-12", "/roasts/roast-13")).toBe(false);
    expect(transitionTypes("/roasts", "/roasts/roast-13")).toBe(false);
  });

  it("treats the same Roast Log selection as a page on mobile", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: false,
    } as MediaQueryList));

    expect(transitionTypes("/roasts", "/roasts/roast-13")).toEqual([
      "route-forward",
    ]);
  });
});
