import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderApp } from "./render";
import { withRealApi } from "./real-api";

withRealApi();

describe("the shell", () => {
  it("offers the four sections in the design's order, then Add green lot", async () => {
    renderApp("/roasters");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Roast log",
      "Green lots",
      "Cupping",
      "Roasters",
      "Add green lot",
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

  it("labels the icon buttons", async () => {
    renderApp("/roasters");
    expect(await screen.findByRole("link", { name: "Search" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Account" })).toBeInTheDocument();
    const header = within(screen.getByRole("banner"));
    expect(header.getByRole("link", { name: "Add green lot" })).toHaveAttribute("href", "/green-lots/new");
  });
});
