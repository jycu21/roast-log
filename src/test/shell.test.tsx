import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderApp } from "./render";
import { http, HttpResponse } from "msw";
import { withRealApi } from "./real-api";
import { server } from "./server";

const { app } = withRealApi();

describe("the shell", () => {
  it("offers the four sections in the design's order, then Plan a roast", async () => {
    renderApp("/roasters");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    // Each section also carries its short name, shown instead under 1180px.
    expect(nav.getAllByRole("link").map((link) => link.querySelector(".nav-long")?.textContent ?? link.textContent)).toEqual([
      "Roast log",
      "Green lots",
      "Cupping",
      "Roasters",
      "Plan a roast",
    ]);
  });

  it("marks the section you are in", async () => {
    renderApp("/roasters");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    expect(nav.getByRole("link", { name: "Roasters" })).toHaveAttribute("aria-current", "page");
    expect(nav.getByRole("link", { name: "Roast log" })).not.toHaveAttribute("aria-current");
  });

  it("opens the log on all machines and keeps its filter separate from the recording machine", async () => {
    const user = userEvent.setup();
    const added = await app().handle(new Request("http://local/api/roasters", {
      method: "POST", body: JSON.stringify({ name: "Bullet R2" }), headers: { "content-type": "application/json" },
    }));
    const { id } = (await added.json()) as { id: string };
    localStorage.setItem("roast-log.roaster", "machine-kaleido-m10");
    renderApp("/");
    const chip = await screen.findByRole("combobox", { name: "Roaster" });
    expect(screen.queryByRole("button", { name: "KALEIDO M10" })).not.toBeInTheDocument();
    expect(chip).toHaveDisplayValue("All");
    await user.selectOptions(chip, id);
    expect(chip).toHaveValue(id);
    expect(localStorage.getItem("roast-log.roaster")).toBe("machine-kaleido-m10");
  });

  it("sends Plan a roast to Add green lot while there is no lot to plan", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasters");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    await user.click(nav.getByRole("link", { name: "Plan a roast" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/green-lots/new"));
  });

  it("shows the empty lots and cupping pages before anything is added", async () => {
    renderApp("/lots");
    expect(await screen.findByText("Add your first green lot")).toBeInTheDocument();
    expect(screen.getByText("No lots yet")).toBeInTheDocument();
  });

  it("shows nothing to cup and no cuppings on an empty cupping page", async () => {
    renderApp("/cupping");
    expect(await screen.findByText("Nothing to cup")).toBeInTheDocument();
    expect(screen.getAllByText("No cuppings yet")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Record a roast" })).toHaveAttribute("href", "/record");
  });

  it("labels the icon buttons", async () => {
    renderApp("/roasters");
    expect(await screen.findByRole("link", { name: "Search" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Sign out" })).toHaveAttribute("href", "/cdn-cgi/access/logout");
  });

  it("tells a visitor the log is view only and offers sign-in", async () => {
    server.use(http.get("*/api/session", () => HttpResponse.json({ canEdit: false })));
    renderApp("/roasters");
    expect(await screen.findByRole("link", { name: "View only · Sign in" })).toHaveAttribute("href", "/api/login");
    expect(screen.queryByRole("link", { name: "Sign out" })).not.toBeInTheDocument();
  });

  it("shows a visitor a sign-in note instead of a recording page", async () => {
    server.use(http.get("*/api/session", () => HttpResponse.json({ canEdit: false })));
    renderApp("/record");
    expect(await screen.findByRole("heading", { name: "View only" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/api/login");
    expect(screen.queryByRole("button", { name: "Save roast" })).not.toBeInTheDocument();
  });

  it("opens Roasts to finish to a visitor, read only", async () => {
    server.use(http.get("*/api/session", () => HttpResponse.json({ canEdit: false })));
    renderApp("/pending");
    expect(await screen.findByRole("heading", { name: "Roasts to finish" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "View only" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "+ Record next roast" })).not.toBeInTheDocument();
  });

  it("takes a visitor from an editor to the page it edits", async () => {
    server.use(http.get("*/api/session", () => HttpResponse.json({ canEdit: false })));
    const { router } = renderApp("/green-lots/lot-1/edit");
    await waitFor(() => expect(router.state.location.pathname).toBe("/green-lots/lot-1"));
  });

  it("hides Plan a roast, Record roast and the roaster editing buttons from a visitor", async () => {
    server.use(http.get("*/api/session", () => HttpResponse.json({ canEdit: false })));
    renderApp("/roasters");
    await screen.findByRole("link", { name: "View only · Sign in" });
    expect(await screen.findByRole("button", { name: "Kaleido M10" })).toBeInTheDocument();
    for (const name of ["Add roaster", "Add size", "Save sheet", "Add control", "Save, not checked yet"])
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Plan a roast" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Record roast" })).not.toBeInTheDocument();
  });

  it("puts Record roast in the middle of the phone tab bar", async () => {
    renderApp("/roasters");
    const tabs = within(await screen.findByRole("navigation", { name: "Sections" }));
    expect(tabs.getAllByRole("link").map((link) => link.getAttribute("aria-label") ?? link.textContent)).toEqual([
      "Log", "Lots", "Record roast", "Cupping", "Roasters",
    ]);
    expect(tabs.getByRole("link", { name: "Record roast" })).toHaveAttribute("href", "/record");
    expect(tabs.getByRole("link", { name: "Roasters" })).toHaveAttribute("aria-current", "page");
  });
});
