import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderApp } from "./render";
import { withRealApi } from "./real-api";

withRealApi();

describe("the shell", () => {
  it("offers the four sections in the design's order, then Plan a roast", async () => {
    renderApp("/roasters");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual([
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

  it("picks the roaster on the screen it changes, not in the header", async () => {
    const user = userEvent.setup();
    renderApp("/");
    const chip = await screen.findByRole("combobox", { name: "Roaster" });
    expect(screen.queryByRole("button", { name: "KALEIDO M10" })).not.toBeInTheDocument();
    expect(chip).toHaveValue("machine-kaleido-m10");
    await user.selectOptions(chip, "machine-kaleido-m2");
    expect(chip).toHaveValue("machine-kaleido-m2");
    expect(localStorage.getItem("roast-log.roaster")).toBe("machine-kaleido-m2");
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
    expect(screen.getByRole("link", { name: "Record a roast" })).toHaveAttribute("href", "/plans/new");
  });

  it("labels the icon buttons", async () => {
    renderApp("/roasters");
    expect(await screen.findByRole("link", { name: "Search" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Account" })).toBeInTheDocument();
    const header = within(screen.getByRole("banner"));
    expect(header.getByRole("link", { name: "Plan a roast" })).toHaveAttribute("href", "/plans/new");
  });
});
