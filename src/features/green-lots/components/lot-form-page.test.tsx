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
    await user.type(screen.getByLabelText("Search origins"), "rwa");
    await user.click(within(screen.getByRole("listbox", { name: "Origins" })).getByRole("option", { name: "Rwanda" }));
    await user.type(screen.getByLabelText("Lowest altitude"), "1700");
    await user.type(screen.getByLabelText("Highest altitude"), "1900");
    await user.type(screen.getByLabelText("Search crop years"), "2025/26");
    await user.click(screen.getByRole("button", { name: "+ Add “2025/26”" }));
    expect(screen.getByLabelText("Received")).toHaveValue("");
    await user.type(screen.getByLabelText("Received"), "02 Dec 2026");
    await user.click(within(screen.getByRole("listbox", { name: "Processes" })).getByRole("option", { name: "Washed" }));
    await user.type(screen.getByLabelText("Received weight · g"), "10 000");
    await user.type(screen.getByLabelText("Density · g/L"), "780");

    expect(screen.queryByLabelText(/Short name/)).not.toBeInTheDocument();
    expect(screen.getAllByText("Rwanda Inzovu Peaberry").length).toBeGreaterThan(0);
    expect(screen.getByText("RWANDA · WASHED · 2025/26 CROP")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save lot" }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/green-lots\/lot-/));
    const [lot] = (await lots()).lots;
    expect(lot).toMatchObject({
      name: "Rwanda Inzovu Peaberry", origin: "Rwanda", altitudeMinM: 1700, altitudeMaxM: 1900,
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
    await user.click(screen.getByRole("button", { name: "+ Add “was”" }));
    expect(list.getByRole("option", { name: "was" })).toHaveAttribute("aria-selected", "true");
  });

  it("offers values from earlier lots and keeps a new one as typed", async () => {
    const user = userEvent.setup();
    await app().handle(new Request("http://local/api/green-lots", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Earlier", origin: "Rwanda", region: "Nyamasheke", variety: null, altitudeMinM: 1700,
        altitudeMaxM: null, supplier: "Sucafina", cropYear: null, receivedDate: null, process: null, receivedGrams: null,
        densityGramsPerLitre: null, moisturePct: null,
      }),
    }));
    renderApp("/green-lots/new");
    await screen.findByLabelText("Name");
    const origins = within(screen.getByRole("listbox", { name: "Origins" }));

    await user.type(screen.getByLabelText("Search origins"), "RWANDA");
    expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
    await user.click(origins.getByRole("option", { name: "Rwanda" }));
    expect(origins.getByRole("option", { name: "Rwanda" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Where in Rwanda, e.g. a district or washing station area.")).toBeInTheDocument();
    expect(within(screen.getByRole("listbox", { name: "Regions" })).getAllByRole("option").map((o) => o.textContent)).toEqual(["Nyamasheke"]);

    await user.type(screen.getByLabelText("Search suppliers"), "Osito");
    await user.click(screen.getByRole("button", { name: "+ Add “Osito”" }));
    const suppliers = within(screen.getByRole("listbox", { name: "Suppliers" }));
    expect(suppliers.getByRole("option", { name: "Osito" })).toHaveAttribute("aria-selected", "true");
    await user.click(suppliers.getByRole("option", { name: "Osito" }));
    expect(suppliers.queryByRole("option", { name: "Osito" })).not.toBeInTheDocument();
    expect(suppliers.getByRole("option", { name: "Sucafina" })).toHaveAttribute("aria-selected", "false");

    await user.click(origins.getByRole("option", { name: "Ethiopia" }));
    expect(screen.queryByRole("listbox", { name: "Regions" })).not.toBeInTheDocument();
  });

  it("marks what it cannot read and saves nothing", async () => {
    const user = userEvent.setup();
    renderApp("/green-lots/new");
    await user.type(await screen.findByLabelText("Received"), "soon");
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
