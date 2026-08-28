import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { delay, graphql, http, HttpResponse } from "msw";
import { renderApp } from "./render";
import { server } from "./server";

/**
 * §9: "Root error boundary, route pending state, and unknown-roast 404 all
 * render."
 *
 * These are the three states that only ever show up in front of a user, which
 * is exactly why they rot unnoticed. Each one is asserted here rather than
 * trusted.
 */
describe("application states", () => {
  it("shows a pending state before the first response lands", async () => {
    // Held open deliberately: against the instant mock the loading state comes
    // and goes inside one tick, and a test that never sees it proves nothing.
    server.use(
      // Returning nothing falls through to the default handler, so the
      // response is still the real one — just late.
      http.get("/api/roasts", async () => {
        await delay(50);
      }),
    );

    renderApp("/roasts");

    expect(await screen.findByText("Loading…")).toBeInTheDocument();
    await screen.findByText("14 / 14 roasts shown");
  });

  it("renders a failure state instead of an empty table when a REST read fails", async () => {
    server.use(
      http.get("/api/roasts", () =>
        HttpResponse.json(
          { error: { code: "INVALID_ACTION", message: "Upstream is down." } },
          { status: 503 },
        ),
      ),
    );

    renderApp("/roasts");

    expect(
      await screen.findByText("This page could not load."),
    ).toBeInTheDocument();
    // The message is shown, not swallowed — the error link deliberately passes
    // errors through to the component.
    expect(screen.getByText("Upstream is down.")).toBeInTheDocument();
  });

  it("survives a transport-level failure", async () => {
    server.use(graphql.query("RoasterList", () => HttpResponse.error()));

    renderApp("/roasters");
    expect(
      await screen.findByText("This page could not load."),
    ).toBeInTheDocument();
  });

  it("404s on an unknown roast", async () => {
    renderApp("/roasts/roast-nope");
    expect(await screen.findByText("No such roast.")).toBeInTheDocument();
  });

  it("404s on an unknown green lot", async () => {
    renderApp("/green-lots/lot-nope");
    expect(await screen.findByText("No such lot.")).toBeInTheDocument();
  });

  it("404s on a path that is not a route at all", async () => {
    renderApp("/nonsense");
    expect(await screen.findByText("No such page.")).toBeInTheDocument();
  });

  it("opens on the worklist rather than a blank home page", async () => {
    const { router } = renderApp("/");
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/worklist"),
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Todo" }),
    ).toBeInTheDocument();
  });

  it("renders the worklist columns the server decided on", async () => {
    renderApp("/worklist");

    expect(await screen.findByText("Needs details")).toBeInTheDocument();
    expect(screen.getByText("Resting")).toBeInTheDocument();
    expect(screen.getByText("Ready to cup")).toBeInTheDocument();

    // One draft, one resting, one ready in the seed. The bean also appears in
    // the "average score by lot" panel below the board, so this asserts the
    // card rather than the name — and scopes to the desktop tree, because the
    // mobile board renders the same items alongside it (the breakpoint is CSS,
    // which jsdom does not apply).
    const board = document.querySelector('[data-layout="board-desktop"]');
    expect(board).not.toBeNull();
    expect(
      within(board as HTMLElement).getByRole("link", {
        name: /14\s*Kenya Kiambu AA/,
      }),
    ).toBeInTheDocument();
  });

  it("shows the two summary panels under the board", async () => {
    renderApp("/worklist");

    expect(await screen.findByText("Recently cupped")).toBeInTheDocument();
    expect(screen.getByText("Average score by lot")).toBeInTheDocument();

    // Six at most, newest first. The seed has eight cupped roasts, so this
    // pins the cap rather than the count.
    const panel = screen.getByRole("region", { name: "Recently cupped" });
    const rows = await within(panel).findAllByRole("link");
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent("11");
  });
});
