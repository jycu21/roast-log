import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderApp } from "../../../test/render";

describe("roasters", () => {
  it("renders the durable machine catalogue with status and roast counts", async () => {
    renderApp("/roasters");

    expect(await screen.findByText("Kaleido M10")).toBeInTheDocument();
    expect(screen.getByText("Kaleido M2")).toBeInTheDocument();
    expect(screen.getByText("Probat P12")).toBeInTheDocument();
    expect(screen.getAllByText("Active")).toHaveLength(2);
    expect(screen.getByText("Retired")).toBeInTheDocument();
    expect(screen.getByText(/14 roasts/)).toBeInTheDocument();
  });

  it("does not offer unsupported catalogue mutations", async () => {
    renderApp("/roasters");
    await screen.findByText("Kaleido M10");

    expect(screen.queryByRole("form", { name: "New roaster" })).toBeNull();
    expect(screen.queryByRole("button", { name: /delete|retire|active/i })).toBeNull();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });
});
