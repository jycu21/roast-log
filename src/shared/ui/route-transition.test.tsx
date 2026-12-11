import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderApp } from "../../test/render";
import { routeViewTransition } from "./route-transition";

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "startViewTransition");
});

const transitionTypes = (
  from: string,
  to: string,
  { fromIndex = 1, toIndex = 2, pathChanged = true } = {},
) => {
  if (typeof routeViewTransition.types !== "function")
    throw new Error("Route transition types must be derived from the route change.");
  return routeViewTransition.types({
    fromLocation: { pathname: from, state: { __TSR_index: fromIndex } } as never,
    toLocation: { pathname: to, state: { __TSR_index: toIndex } } as never,
    pathChanged,
  });
};

/** jsdom has no View Transition API; this one runs the update at once. */
const fakeViewTransitions = (onStart: () => void = () => undefined) => {
  Object.defineProperty(document, "startViewTransition", {
    configurable: true,
    writable: true,
    value: (arg: unknown) => {
      onStart();
      const update =
        typeof arg === "function"
          ? (arg as () => unknown)
          : (arg as { update: () => unknown }).update;
      const done = Promise.resolve(update());
      return {
        updateCallbackDone: done,
        ready: done,
        finished: done,
        skipTransition: () => undefined,
        types: new Set<string>(),
      };
    },
  });
};

describe("the shared route transition", () => {
  it("renders routed pages immediately without the old loading curtain", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const { router } = renderApp("/roasts");

    expect(screen.queryByText("Loading")).not.toBeInTheDocument();

    await act(async () => {
      await router.navigate({ to: "/roasters" });
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Roasters" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();
  });

  it("goes forward to every new page and back only to an earlier history entry", () => {
    expect(transitionTypes("/lots", "/green-lots/lot-1")).toEqual(["route-forward"]);
    // A link up to the list is still a new page.
    expect(transitionTypes("/green-lots/lot-1", "/lots")).toEqual(["route-forward"]);
    expect(transitionTypes("/cupping", "/lots", { fromIndex: 3, toIndex: 4 })).toEqual(["route-forward"]);
    expect(transitionTypes("/green-lots/lot-1", "/lots", { fromIndex: 2, toIndex: 1 })).toEqual(["route-back"]);
    expect(transitionTypes("/roasters", "/cupping", { fromIndex: 5, toIndex: 2 })).toEqual(["route-back"]);
    // A redirect replaces the entry: forward.
    expect(transitionTypes("/green-lots", "/lots", { fromIndex: 2, toIndex: 2 })).toEqual(["route-forward"]);
  });

  it("marks the browser Back button as back in the running app", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    fakeViewTransitions();
    // The router asks CSS whether the browser knows transition types; jsdom does not.
    vi.stubGlobal("CSS", { supports: () => true });
    const seen: (string[] | false)[] = [];
    const types = routeViewTransition.types;
    vi.spyOn(routeViewTransition, "types").mockImplementation((info) => {
      const result = types(info);
      seen.push(result);
      return result;
    });
    const { router } = renderApp("/roasters", { viewTransition: true });
    await screen.findByRole("heading", { level: 1, name: "Roasters" });
    await waitFor(() => expect(router.state.resolvedLocation?.pathname).toBe("/roasters"));
    await act(async () => { await router.navigate({ to: "/cupping" }); });
    await act(async () => {
      router.history.back();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(seen.filter((t) => t !== false)).toEqual([["route-forward"], ["route-back"]]);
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
  /**
   * The regression this guards: a routed page that decides what to render from
   * the router's CURRENT pathname unmounts itself as soon as a navigation
   * starts — which is before the browser captures the outgoing snapshot. The
   * old page then leaves in a hard cut rather than animating out, and the whole
   * transition reads as broken. Roast Log was the one layout doing this.
   */
  it("still holds the outgoing page when the browser takes its snapshot", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);

    const outgoing: string[] = [];
    fakeViewTransitions(() => outgoing.push(document.querySelector("main")?.textContent ?? ""));

    const { router } = renderApp("/roasters", { viewTransition: true });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Roasters" }),
    ).toBeInTheDocument();

    // Only the navigation itself is under test; the first mount has no
    // outgoing page to hold on to.
    outgoing.length = 0;

    await act(async () => {
      await router.navigate({ to: "/nonsense" as never });
    });

    expect(outgoing).toHaveLength(1);
    expect(outgoing[0]).toContain("Roasters");
  });
});
