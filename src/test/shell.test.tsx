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

  it("switches roaster from the header and remembers the choice", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    const m10 = await screen.findByRole("button", { name: "KALEIDO M10" });
    const m2 = screen.getByRole("button", { name: "KALEIDO M2" });
    expect(m10).toHaveAttribute("aria-pressed", "true");
    await user.click(m2);
    expect(m2).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("roast-log.roaster")).toBe("machine-kaleido-m2");
  });

  it("labels the icon buttons", async () => {
    renderApp("/roasters");
    expect(await screen.findByRole("link", { name: "Search" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Account" })).toBeInTheDocument();
  });
});
