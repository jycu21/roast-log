import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { renderApp } from "../../../test/render";
import { withRealApi } from "../../../test/real-api";
import type { Lot, RoastRecord, Roaster, RunSheetRow } from "../../../shared/api/contracts";

const { app } = withRealApi();

const call = async <T,>(method: string, path: string, body?: unknown): Promise<T> =>
  (await app().handle(new Request(`http://local${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  }))).json() as Promise<T>;

const drafts = async () => (await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records?drafts=1")).roasts;
const record = (id: string) => call<RoastRecord>("GET", `/api/roast-records/${id}`);

/** The Kaleido M10 with its 833 g table as the default for every coffee. */
const setUp = async () => {
  const lot = await call<Lot>("POST", "/api/green-lots", {
    name: "Ethiopia Kayon", origin: "Ethiopia", region: null, variety: null, altitudeMinM: null, altitudeMaxM: null,
    supplier: null, cropYear: null, receivedDate: null, process: "Natural", receivedGrams: 5000, densityGramsPerLitre: null, moisturePct: null,
  });
  const m = (await call<Roaster[]>("GET", "/api/roasters")).find(r => r.name === "Kaleido M10")!;
  const roaster = await call<Roaster>("PUT", `/api/roasters/${m.id}/controls`, { controls: m.controls, btProbe: "BT", verified: true, configRevision: m.configRevision });
  const [heat, air, drum] = roaster.controls.map(c => c.id);
  const table: RunSheetRow[] = [
    { id: "charge", time: { kind: "CHARGE" }, stage: "Charge", watchFor: "", settings: { [heat!]: 75, [air!]: 30, [drum!]: 70 } },
    { id: "160", time: { kind: "BT", probe: "BT", c: 160 }, stage: "", watchFor: "", settings: { [heat!]: 65, [air!]: null, [drum!]: null } },
    { id: "198", time: { kind: "BT", probe: "BT", c: 198 }, stage: "", watchFor: "", settings: { [heat!]: null, [air!]: 100, [drum!]: null } },
    { id: "drop", time: { kind: "BT", probe: "BT", c: 207 }, stage: "", watchFor: "", milestone: "DROP", settings: {} },
  ];
  const sized = await call<Roaster>("PUT", `/api/roasters/${m.id}/sizes/833`, { chargeC: 202, rows: table });
  const slot = sized.sizes.find(s => s.grams === 833)!;
  await call("PUT", `/api/roasters/${m.id}/default-size`, { slotId: slot.slotId });
  return { lot, roaster, table };
};

const phoneScreen = () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({ matches: query.includes("max-width"), media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never;
  onTestFinished(() => { window.matchMedia = original; });
};

describe("Record roast", () => {
  it("starts on the roaster's default batch size and its table, and saves a batch as followed", async () => {
    const user = userEvent.setup();
    const { table } = await setUp();
    renderApp("/record");
    expect(await screen.findByRole("radio", { name: "833 g · default" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText("Green in · g")).toHaveValue("833");
    expect(screen.getByText("833 g table")).toBeInTheDocument();
    expect(screen.getByText("Charge 202 °C")).toBeInTheDocument();
    expect(screen.queryByText(/followed the table|count as followed/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save R-001" }));
    expect(await screen.findByText("R-001 saved. Next batch is ready.")).toBeInTheDocument();
    const [saved] = await drafts();
    expect(saved).toMatchObject({ chargeGrams: 833, intendedGrams: 833, evidence: { mode: "FOLLOWED", plannedChargeC: 202 } });
    expect((await record(saved!.id)).sourceRows).toEqual(table);
    expect(screen.getByLabelText("Green in · g")).toHaveValue("833");
    expect(within(screen.getByRole("region", { name: "To weigh" })).getByText("R-001")).toBeInTheDocument();
  });

  it("counts changed steps on the Save button, undoes one, and saves the changes", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/record");
    const heat = await screen.findByRole("textbox", { name: "Heat at step 2" });
    await user.clear(heat);
    await user.type(heat, "60");
    expect(screen.getByRole("button", { name: "Save R-001 · 1 change" })).toBeInTheDocument();
    expect(screen.getByText("1 change from the table.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("button", { name: "Save R-001" })).toBeInTheDocument();
    await user.clear(screen.getByRole("textbox", { name: "Heat at step 2" }));
    await user.type(screen.getByRole("textbox", { name: "Heat at step 2" }), "60");
    await user.click(screen.getByRole("button", { name: "Save R-001 · 1 change" }));
    expect(await screen.findByText("R-001 saved. Next batch is ready.")).toBeInTheDocument();
    const saved = await record((await drafts())[0]!.id);
    expect(saved.evidence?.mode).toBe("CHANGED");
    expect(Object.values(saved.rows[1]!.settings)).toContain(60);
    expect(screen.getByRole("button", { name: "Save R-002" })).toBeInTheDocument();
  });

  it("asks for the last batch's roasted weight before saving the next, and lets it keep cooling", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/record");
    await user.click(await screen.findByRole("button", { name: "Save R-001" }));
    expect(await screen.findByText("R-001 saved. Next batch is ready.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save R-002" }));
    expect(screen.getByText("Weigh R-001 first")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Still cooling" }));
    expect(await screen.findByText("R-002 saved. Next batch is ready.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save R-003" }));
    expect(screen.getByText("Weigh R-002 first")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Roasted weight of R-002 · g" }), "720");
    await user.click(screen.getByRole("button", { name: "Save weight and R-003" }));
    expect(await screen.findByText("R-003 saved. Next batch is ready.")).toBeInTheDocument();
    const byNumber = Object.fromEntries((await drafts()).map(d => [d.number, d]));
    expect(byNumber["R-002"]).toMatchObject({ roastedGrams: 720 });
    expect(byNumber["R-001"]).toMatchObject({ roastedGrams: null });
    const strip = screen.getByRole("region", { name: "To weigh" });
    expect(within(strip).queryByText("R-002")).toBeNull();
    const row = within(strip).getByText("R-001").closest("div")!;
    await user.click(within(row).getByRole("button", { name: "Not taken" }));
    await waitFor(async () => expect((await drafts()).find(d => d.number === "R-001")).toMatchObject({ weightNotTaken: true }));
    expect(within(strip).queryByText("R-001")).toBeNull();
  });

  it("keeps a batch saved when its photo fails, and sends the photo again without a second batch", async () => {
    const user = userEvent.setup();
    await setUp();
    const { api } = await import("../../../shared/api/client");
    const attach = vi.spyOn(api, "attach").mockRejectedValueOnce(new Error("Photo didn't upload. Try again."));
    onTestFinished(() => attach.mockRestore());
    renderApp("/record");
    await user.upload(await screen.findByLabelText("Add photo"), new File(["x"], "screen.jpg", { type: "image/jpeg" }));
    await user.click(screen.getByRole("button", { name: "Save R-001" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Photo didn't upload. Try again.");
    expect(await drafts()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Save R-001" }));
    expect(await screen.findByText("R-001 saved. Next batch is ready.")).toBeInTheDocument();
    expect(await drafts()).toHaveLength(1);
    expect(attach).toHaveBeenCalledTimes(2);
  });

  it("edits a step on a phone with Cancel and Save change, and adds an extra step", async () => {
    phoneScreen();
    const user = userEvent.setup();
    await setUp();
    renderApp("/record");
    await user.click(await screen.findByRole("button", { name: "Step at 160 °C" }));
    const editor = screen.getByRole("group", { name: "Edit step 2" });
    expect(within(editor).getAllByText("Table: 65")).toHaveLength(1);
    await user.click(within(editor).getByRole("button", { name: "Lower Heat" }));
    expect(within(editor).getByRole("textbox", { name: "Heat" })).toHaveValue("60");
    await user.click(within(editor).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Save R-001" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Step at 160 °C" }));
    await user.click(screen.getByRole("button", { name: "Lower Heat" }));
    await user.click(screen.getByRole("button", { name: "Save change" }));
    expect(screen.getByRole("button", { name: "Step at 160 °C, changed" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save R-001 · 1 change" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "+ Add extra step" }));
    expect(screen.getByRole("textbox", { name: "At BT" })).toHaveValue("200");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: /Step at 200 °C/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "+ Add extra step" }));
    await user.click(screen.getByRole("button", { name: "Save change" }));
    expect(screen.getByRole("button", { name: "Save R-001 · 2 changes" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Step at 200 °C, changed" }));
    await user.click(screen.getByRole("button", { name: "Remove step" }));
    expect(screen.getByRole("button", { name: "Save R-001 · 1 change" })).toBeInTheDocument();
  });

  it("switches roaster, and says when a roaster has no batch sizes yet", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/record");
    await user.click(await screen.findByRole("radio", { name: "Kaleido M2" }));
    expect(await screen.findByText(/No batch sizes set up for Kaleido M2 yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Not sure what was followed · check at end of day" })).toBeNull();
  });
});
