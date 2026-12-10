import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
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
    await screen.findByText("14 / 14 roasts");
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
    server.use(http.get("/api/roasters", () => HttpResponse.error()));

    renderApp("/roasters");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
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

  it("opens on Home rather than a blank page", async () => {
    const { router } = renderApp("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Home" }),
    ).toBeInTheDocument();
  });

  it("still resolves the old worklist URL, which links point at", async () => {
    const { router } = renderApp("/worklist");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Home" }),
    ).toBeInTheDocument();
  });

  it("renders the work items the server decided on", async () => {
    renderApp("/");

    // One draft, one resting, one ready in the seed. Each carries the kind the
    // SERVER assigned it, never a client-side partition of roast status.
    const todo = await screen.findByRole("region", { name: "Todo" });
    expect(within(todo).getByText("Needs details")).toBeInTheDocument();
    expect(within(todo).getByText("Resting")).toBeInTheDocument();
    expect(within(todo).getByText("Ready to cup")).toBeInTheDocument();

    // The bean also appears in the "average score by lot" panel further down,
    // so this scopes to the list rather than to the name.
    expect(
      within(todo).getByRole("link", { name: /Kenya Kiambu AA · Roast 14/ }),
    ).toBeInTheDocument();
  });

  it("shows the two summary panels under the board", async () => {
    renderApp("/");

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
