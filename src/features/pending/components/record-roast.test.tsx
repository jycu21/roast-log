import { cleanup, screen, waitFor, within } from "@testing-library/react";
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

/** After a save: the saved screen, then on to the next batch. */
const savedThenNext = async (number: string) => {
  expect(await screen.findByRole("heading", { level: 1, name: `${number} saved` })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Record next roast" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Record roast" })).toBeInTheDocument();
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
    await savedThenNext("R-001");
    const [saved] = await drafts();
    expect(saved).toMatchObject({ chargeGrams: 833, intendedGrams: 833, evidence: { mode: "FOLLOWED", plannedChargeC: 202 } });
    expect((await record(saved!.id)).sourceRows).toEqual(table);
    expect(screen.getByLabelText("Green in · g")).toHaveValue("833");
    expect(within(screen.getByRole("region", { name: "To weigh" })).getByText("R-001")).toBeInTheDocument();
  });

  it("can mark an older roast as skipped for cupping while recording", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/record");
    const box = await screen.findByRole("checkbox", { name: /Skip cupping queue/ });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(box).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save R-001" }));
    await savedThenNext("R-001");
    const [saved] = await drafts();
    expect(saved?.skipCupping).toBe(true);
  });

  it("opens on the coffee's saved profile for the batch size, and can still use the table", async () => {
    const user = userEvent.setup();
    const { lot, roaster, table } = await setUp();
    const sized = (await call<Roaster>("GET", `/api/roasters/${roaster.id}`)).sizes.find(s => s.grams === 833)!;
    const [heat] = roaster.controls.map(c => c.id);
    const changed = table.map(r => ({ ...r, why: "", ...(r.id === "160" ? { settings: { ...r.settings, [heat!]: 60 } } : {}) }));
    const source = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 833, roastedGrams: 720, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:00:00Z",
      followed: "CHANGED", rows: changed, table: { slotId: sized.slotId, tableRevision: sized.revision, configRevision: roaster.configRevision },
    });
    await call("PUT", `/api/roast-records/${source.id}/profile`, { name: "V4.3" });

    renderApp("/record");
    const steps = await screen.findByRole("radiogroup", { name: "Steps from" });
    expect(within(steps).getByRole("radio", { name: /V4\.3 profile from R-001/ })).toHaveAttribute("aria-checked", "true");
    await user.type(screen.getByLabelText("Roasted out · g"), "720");
    await user.click(screen.getByRole("button", { name: "Save R-002" }));
    await savedThenNext("R-002");
    const fromProfile = (await drafts()).find(d => d.number === "R-002")!;
    expect(fromProfile).toMatchObject({ planName: "V4.3", evidence: { mode: "FOLLOWED" } });
    expect((await record(fromProfile.id)).sourceRows).toEqual(changed.map(({ why: _why, ...r }) => r));

    await user.click(within(screen.getByRole("radiogroup", { name: "Steps from" })).getByRole("radio", { name: "833 g table" }));
    await user.click(screen.getByRole("button", { name: "Save R-003" }));
    await savedThenNext("R-003");
    expect((await drafts()).find(d => d.number === "R-003")).toMatchObject({ planName: null });

    cleanup();
    renderApp(`/roasts/${fromProfile.id}/record`);
    expect(await screen.findByText("Did you follow V4.3?")).toBeInTheDocument();
  });

  it("shows the batch as saved, with the next batch and the end of the day one tap away", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    renderApp("/record");
    await user.click(await screen.findByRole("button", { name: "Save R-001" }));
    expect(await screen.findByRole("heading", { level: 1, name: "R-001 saved" })).toBeInTheDocument();
    expect(screen.getByText(`${lot.name} · 833 g`)).toBeInTheDocument();
    expect(screen.queryByLabelText("Green in · g")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Done roasting · fill in details for 1" })).toHaveAttribute("href", "/pending");
    expect(screen.getByText(`Record next roast opens R-002 with Kaleido M10, ${lot.name} and 833 g already picked.`)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "To weigh" })).getByText("R-001")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Record next roast" }));
    expect(screen.getByLabelText("Green in · g")).toHaveValue("833");
    expect(screen.getByRole("button", { name: "Save R-002" })).toBeInTheDocument();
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
    await savedThenNext("R-001");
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
    await savedThenNext("R-001");
    await user.click(screen.getByRole("button", { name: "Save R-002" }));
    expect(screen.getByText("Weigh R-001 first")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Still cooling" }));
    await savedThenNext("R-002");
    await user.click(screen.getByRole("button", { name: "Save R-003" }));
    expect(screen.getByText("Weigh R-002 first")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Roasted weight of R-002 · g" }), "720");
    await user.click(screen.getByRole("button", { name: "Save weight and R-003" }));
    await savedThenNext("R-003");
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

  it("keeps Not sure when the next save first asks for the last batch's weight", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/record");
    await user.click(await screen.findByRole("button", { name: "Save R-001" }));
    await savedThenNext("R-001");
    await user.click(screen.getByRole("button", { name: "Not sure what was followed · check at end of day" }));
    await user.click(screen.getByRole("button", { name: "Still cooling" }));
    await savedThenNext("R-002");
    await user.click(screen.getByRole("button", { name: "Not sure what was followed · check at end of day" }));
    await user.type(screen.getByRole("textbox", { name: "Roasted weight of R-002 · g" }), "720");
    await user.click(screen.getByRole("button", { name: "Save weight and R-003" }));
    await savedThenNext("R-003");
    const byNumber = Object.fromEntries((await drafts()).map(d => [d.number, d]));
    expect(byNumber["R-002"]!.evidence?.mode).toBe("UNKNOWN");
    expect(byNumber["R-003"]!.evidence?.mode).toBe("UNKNOWN");
  });

  it("flags a green weight that differs from the table, so it isn't compared with the table's batches", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/record");
    const green = await screen.findByLabelText("Green in · g");
    await user.clear(green);
    await user.type(green, "900");
    expect(screen.getByText(/The table is for 833 g\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save R-001" }));
    await savedThenNext("R-001");
    const [saved] = await drafts();
    expect(saved).toMatchObject({ chargeGrams: 900, evidence: { mode: "FOLLOWED", weightReview: true } });
    const page = renderApp(`/roasts/${saved!.id}/record`);
    await user.click(await screen.findByRole("checkbox", { name: /You charged 900 g, but the plan is for 833 g/ }));
    await user.type(screen.getByLabelText("Roasted weight · g"), "770");
    await user.click(screen.getByRole("button", { name: "Save roast" }));
    await waitFor(async () => expect((await record(saved!.id)).evidence?.weightReview).toBe(false));
    page.unmount();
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
    await savedThenNext("R-001");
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
    await call("POST", "/api/roasters", { name: "Bullet R2" });
    renderApp("/record");
    await user.click(await screen.findByRole("radio", { name: "Bullet R2" }));
    expect(await screen.findByText(/No batch sizes set up for Bullet R2 yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Not sure what was followed · check at end of day" })).toBeNull();
  });
});

describe("a roast day", () => {
  it("records three batches, survives a failed photo and a reload, weighs out of order and finishes", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { api } = await import("../../../shared/api/client");
    const first = renderApp("/record");
    await user.click(await screen.findByRole("button", { name: "Save R-001" }));
    await savedThenNext("R-001");

    const attach = vi.spyOn(api, "attach").mockRejectedValueOnce(new Error("Photo didn't upload. Try again."));
    onTestFinished(() => attach.mockRestore());
    await user.upload(screen.getByLabelText("Add photo"), new File(["x"], "r2.jpg", { type: "image/jpeg" }));
    await user.click(screen.getByRole("button", { name: "Save R-002" }));
    await user.click(screen.getByRole("button", { name: "Still cooling" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Photo didn't upload. Try again.");
    await user.click(screen.getByRole("button", { name: "Save R-002" }));
    await savedThenNext("R-002");
    await user.click(screen.getByRole("button", { name: "Save R-003" }));
    expect(screen.getByText("Weigh R-002 first")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Still cooling" }));
    await savedThenNext("R-003");
    first.unmount();

    renderApp("/record");
    const strip = await screen.findByRole("region", { name: "To weigh" });
    for (const [number, grams] of [["R-003", "722"], ["R-001", "718"]] as const) {
      const row = within(strip).getByText(number).closest("div")!;
      await user.type(within(row).getByRole("textbox"), grams);
      await user.click(within(row).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(within(screen.getByRole("region", { name: "To weigh" })).queryByText(number)).toBeNull());
    }
    const all = await drafts();
    expect(all.map(d => [d.number, d.roastedGrams, d.chargeGrams]).sort()).toEqual([["R-001", 718, 833], ["R-002", null, 833], ["R-003", 722, 833]]);
    expect(new Set(await Promise.all(all.map(async d => (await record(d.id)).planId))).size).toBe(3);
    expect(all.find(d => d.number === "R-002")!.photoId).not.toBeNull();
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).stockGrams).toBe(5000 - 3 * 833);
    const r1 = all.find(d => d.number === "R-001")!;
    const finished = await call<RoastRecord>("PUT", `/api/roast-records/${r1.id}`, {
      roastedGrams: 718, dropTempC: 207, dryEndSeconds: 270, firstCrackSeconds: 493, dropSeconds: 554, chargeGrams: 833, chargeC: 200,
      colour: { bean: null, ground: null }, sourceKind: "PLAN", sourceRows: (await record(r1.id)).sourceRows, rows: [], notes: "",
      review: { mode: "FOLLOWED", states: { roastedGrams: "CONFIRMED" }, observations: [] }, revision: r1.revision, finish: true,
    });
    expect(finished).toMatchObject({ draft: false, evidence: { mode: "FOLLOWED" } });
  });

  it("makes a roast's steps the batch size's table from its page", async () => {
    const user = userEvent.setup();
    const { roaster } = await setUp();
    renderApp("/record");
    const heat = await screen.findByRole("textbox", { name: "Heat at step 2" });
    await user.clear(heat);
    await user.type(heat, "60");
    await user.click(screen.getByRole("button", { name: "Save R-001 · 1 change" }));
    await savedThenNext("R-001");
    const [saved] = await drafts();
    const page = renderApp(`/roasts/${saved!.id}`);
    await user.click(await screen.findByRole("button", { name: "Use as the 833 g table" }));
    expect(screen.getByText(/This replaces the 833 g table on Kaleido M10 with R-001's 4 steps, charge 202 °C/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Replace table" }));
    expect(await screen.findByText("The 833 g table on Kaleido M10 now has R-001's 4 steps.")).toBeInTheDocument();
    const size = (await call<Roaster>("GET", `/api/roasters/${roaster.id}`)).sizes.find(s => s.grams === 833)!;
    expect(size).toMatchObject({ revision: 1, chargeC: 202 });
    expect(Object.values(size.rows![1]!.settings)).toContain(60);
    page.unmount();
  });
});
