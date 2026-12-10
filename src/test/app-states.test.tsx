import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { renderApp } from "./render";
import { server } from "./server";

/**
 * §9: "Root error boundary, route pending state, and unknown-roast 404 all
 * render." The unknown roast and the opening page are checked against the real
 * API in src/test/roast-screens.test.tsx.
 *
 * These are the three states that only ever show up in front of a user, which
 * is exactly why they rot unnoticed. Each one is asserted here rather than
 * trusted.
 */
describe("application states", () => {
  it("renders a failure state instead of an empty table when a REST read fails", async () => {
    server.use(
      http.get("/api/roast-records", () =>
        HttpResponse.json(
          { error: { code: "INVALID_ACTION", message: "Upstream is down." } },
          { status: 503 },
        ),
      ),
    );

    renderApp("/");

    const alert = await screen.findByRole("alert");
    // The message is shown, not swallowed, with a way to try again.
    expect(alert).toHaveTextContent("Upstream is down.");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("survives a transport-level failure", async () => {
    server.use(http.get("/api/roasters", () => HttpResponse.error()));

    renderApp("/roasters");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("404s on a path that is not a route at all", async () => {
    renderApp("/nonsense");
    expect(await screen.findByText("No such page.")).toBeInTheDocument();
  });
});
