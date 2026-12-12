import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderApp } from "../../../test/render";
import { withRealApi } from "../../../test/real-api";
import type { LotListSchema } from "../../../shared/api/contracts";
import type { z } from "zod";

const { app } = withRealApi();

const lots = async () =>
  (await (await app().handle(new Request("http://local/api/green-lots"))).json()) as z.infer<typeof LotListSchema>;

describe("Add green lot", () => {
  it("saves every field and opens the new lot", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/green-lots/new");
    await user.type(await screen.findByLabelText("Name"), "Rwanda Inzovu Peaberry");
    await user.type(screen.getByLabelText("Short name · used as display title"), "Inzovu PB");
    await user.type(screen.getByLabelText("Origin"), "Rwanda");
    await user.type(screen.getByLabelText("Lowest altitude"), "1700");
    await user.type(screen.getByLabelText("Highest altitude"), "1900");
    await user.type(screen.getByLabelText("Crop year"), "2025/26");
    await user.clear(screen.getByLabelText("Received"));
    await user.type(screen.getByLabelText("Received"), "02 Dec 2026");
    await user.click(await screen.findByRole("option", { name: "Washed" }));
    await user.type(screen.getByLabelText("Received weight · g"), "10 000");
    await user.type(screen.getByLabelText("Density · g/L"), "780");

    expect(screen.getByText("Inzovu PB")).toBeInTheDocument();
    expect(screen.getByText("RWANDA · WASHED · 2025/26 CROP")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save lot" }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/green-lots\/lot-/));
    const [lot] = (await lots()).lots;
    expect(lot).toMatchObject({
      name: "Rwanda Inzovu Peaberry", shortName: "Inzovu PB", origin: "Rwanda", altitudeMinM: 1700, altitudeMaxM: 1900,
      cropYear: "2025/26", receivedDate: "2026-12-02", process: "Washed", receivedGrams: 10000, stockGrams: 10000,
      densityGramsPerLitre: 780,
    });
  });

  it("searches processes and adds a new one", async () => {
    const user = userEvent.setup();
    renderApp("/green-lots/new");
    const list = within(await screen.findByRole("listbox", { name: "Processes" }));
    await user.type(screen.getByLabelText("Search processes"), "was");
    expect(list.getAllByRole("option").map((o) => o.textContent)).toEqual(["Washed"]);
    await user.click(screen.getByRole("button", { name: "+ Add “was” as a process" }));
    expect(list.getByRole("option", { name: "was" })).toHaveAttribute("aria-selected", "true");
  });

  it("offers values from earlier lots and keeps a new one as typed", async () => {
    const user = userEvent.setup();
    await app().handle(new Request("http://local/api/green-lots", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Earlier", shortName: null, origin: "Rwanda", region: "Nyamasheke", variety: null, altitudeMinM: 1700,
        altitudeMaxM: null, supplier: "Sucafina", cropYear: null, receivedDate: null, process: null, receivedGrams: null,
        densityGramsPerLitre: null, moisturePct: null,
      }),
    }));
    renderApp("/green-lots/new");
    await user.type(await screen.findByLabelText("Name"), "Next");

    await user.type(screen.getByRole("combobox", { name: "Origin" }), "rwa");
    await user.click(within(screen.getByRole("listbox", { name: "Origin" })).getByRole("option", { name: "Rwanda" }));
    expect(screen.getByRole("combobox", { name: "Origin" })).toHaveValue("Rwanda");

    await user.type(screen.getByRole("combobox", { name: "Region" }), "nyamasheke");
    await user.tab();
    expect(screen.getByRole("combobox", { name: "Region" })).toHaveValue("Nyamasheke");

    await user.type(screen.getByRole("combobox", { name: "Supplier" }), "Osito");
    expect(screen.getByRole("option", { name: "+ Add “Osito”" })).toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveValue("Osito");

    await user.click(screen.getByRole("combobox", { name: "Lowest altitude" }));
    expect(within(screen.getByRole("listbox", { name: "Lowest altitude" })).getAllByRole("option").map((o) => o.textContent)).toEqual(["1700"]);
  });

  it("marks what it cannot read and saves nothing", async () => {
    const user = userEvent.setup();
    renderApp("/green-lots/new");
    await user.clear(await screen.findByLabelText("Received"));
    await user.type(screen.getByLabelText("Received"), "soon");
    await user.click(screen.getByRole("button", { name: "Save lot" }));
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Received")).toHaveAttribute("aria-invalid", "true");
    expect((await lots()).lots).toEqual([]);
  });

  it("saves an untracked lot with no stock", async () => {
    const user = userEvent.setup();
    renderApp("/green-lots/new");
    await user.type(await screen.findByLabelText("Name"), "Sample");
    await user.click(screen.getByRole("radio", { name: "Not tracked" }));
    expect(screen.queryByLabelText("Received weight · g")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save lot" }));
    await waitFor(async () => expect((await lots()).lots[0]).toMatchObject({ name: "Sample", receivedGrams: null, stockGrams: null }));
  });
});
