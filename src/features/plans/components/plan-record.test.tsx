import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { api } from "../../../shared/api/client";
import { renderApp } from "../../../test/render";
import { withRealApi } from "../../../test/real-api";
import type { Lot, Plan, RoastRecord, Roaster, RunSheetRow } from "../../../shared/api/contracts";

const { app } = withRealApi();

const call = async <T,>(method: string, path: string, body?: unknown): Promise<T> =>
  (await app().handle(new Request(`http://local${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  }))).json() as Promise<T>;

const sheet = (roaster: Roaster): RunSheetRow[] => {
  const [heat, air] = roaster.controls;
  const row = (id: string, time: RunSheetRow["time"], stage: string, h: number | null, a: number | null): RunSheetRow =>
    ({ id, time, stage, watchFor: "", settings: { [heat!.id]: h, [air!.id]: a } });
  return [
    row("charge", { kind: "CLOCK", seconds: 0 }, "Charge", 70, 20),
    row("dry", { kind: "CLOCK", seconds: 285 }, "Dry end", null, 30),
    row("maillard", { kind: "CLOCK", seconds: 390 }, "Maillard", 65, null),
    row("fc", { kind: "CLOCK", seconds: 516 }, "First crack", 50, 50),
    row("drop", { kind: "FC", seconds: 80 }, "Drop", null, 90),
  ];
};

const setUp = async () => {
  const lot = await call<Lot>("POST", "/api/green-lots", {
    name: "Rwanda Inzovu Peaberry", origin: "Rwanda", region: null, variety: null,
    altitudeMinM: null, altitudeMaxM: null, supplier: null, cropYear: "2025/26", receivedDate: "2026-10-14",
    process: "Washed", receivedGrams: 10000, densityGramsPerLitre: 782, moisturePct: 10.6,
  });
  const roaster = (await call<Roaster[]>("GET", "/api/roasters")).find((r) => r.name === "Kaleido M10")!;
  await call("PUT", `/api/roasters/${roaster.id}/sizes/1000`, { chargeC: 214, rows: sheet(roaster) });
  return { lot, roaster };
};

describe("plan, record, and the lot", () => {
  it("plans, quick-records the roast, weighs it and finishes the details", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { router } = renderApp(`/plans/new?lotId=${lot.id}`);

    expect(await screen.findByRole("heading", { level: 1, name: "Plan · 1000 g" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Machine default · 1000 g/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText("Charge °C")).toHaveValue("214");
    const heat = screen.getAllByRole("textbox", { name: "Heat" })[2]!;
    await user.clear(heat);
    await user.type(heat, "60{Enter}");
    expect(await screen.findByRole("textbox", { name: "Heat, changed from 65" })).toHaveValue("60");
    expect(screen.getByText("Heat: 65 → 60")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save and record" })).not.toBeInTheDocument();
    expect(screen.getByText("Choose this plan when you record the roast.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
    const fromLot = await waitFor(() => {
      const link = screen.getAllByRole("link", { name: "Record roast" }).find((l) => l.getAttribute("href") === `/record?lotId=${lot.id}`);
      expect(link).toBeDefined();
      return link!;
    });
    await user.click(fromLot);

    await waitFor(() => expect(router.state.location.pathname).toBe("/record"));
    expect(router.state.location.search).toEqual({ lotId: lot.id });
    expect(await screen.findByRole("heading", { level: 1, name: "Record roast" })).toBeInTheDocument();
    expect(screen.getByText("R-001 · 1st roast today")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Rwanda Inzovu Peaberry/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Uses the saved plan for this lot (1000 g).")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "1000 g" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText("Green weight · g")).toHaveValue("1000");
    expect(screen.getByText("Stock after this roast: 9.00 kg")).toBeInTheDocument();
    expect(screen.getByText("Saving takes 1000 g off Rwanda Inzovu Peaberry and locks its plan.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save roast" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
    expect(await screen.findByRole("heading", { level: 1, name: "Batches pending info" })).toBeInTheDocument();
    expect(screen.getByText("Needs weight")).toBeInTheDocument();
    const weight = screen.getByLabelText("Roasted weight · g");
    await user.type(weight, "1000");
    expect(screen.getByRole("alert")).toHaveTextContent("Roasted weight must be less than 1000 g.");
    await user.clear(weight);
    await user.type(weight, "862");
    expect(screen.getByText("(1000 − 862) ÷ 1000 = 13.80%")).toBeInTheDocument();
    expect(screen.getByText("Needs details")).toBeInTheDocument();
    await user.tab();
    const [draft] = (await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records?drafts=1")).roasts;
    await waitFor(async () => expect((await call<RoastRecord>("GET", `/api/roast-records/${draft!.id}`)).roastedGrams).toBe(862));

    await user.click(screen.getByRole("link", { name: "Finish details · 1" }));
    expect(await screen.findByRole("heading", { level: 1, name: "R-001" })).toBeInTheDocument();
    expect(screen.getByLabelText("Actual charge · °C")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Unknown" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Followed the plan" }));
    expect(screen.getByLabelText("Actual charge · °C")).toHaveValue("");
    await user.type(screen.getByLabelText("First crack BT · °C"), "199");
    expect(screen.getByRole("link", { name: /^Batches pending info \/ Rwanda Inzovu Peaberry · plan for \d\d [A-Z][a-z]{2} \/$/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Roasted weight · g")).toHaveValue("862");

    await user.type(screen.getByRole("textbox", { name: "Dry end" }), "4:52");
    await user.type(screen.getByRole("textbox", { name: "First crack" }), "8:34");
    await user.type(screen.getByRole("textbox", { name: "Drop" }), "9:56");
    expect(screen.getByText("7 s later than planned")).toBeInTheDocument();
    expect(screen.getByText("2 s earlier than planned")).toBeInTheDocument();
    expect(screen.getByText("FC+1:22 · 2 s later than planned")).toBeInTheDocument();
    expect(screen.getByText("13.80%")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Whole bean"), "69");
    expect(screen.queryByRole("textbox", { name: "Why" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save roast" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
    expect(await screen.findByText("No batches pending.")).toBeInTheDocument();

    const roast = await call<RoastRecord>("GET", `/api/roast-records/${draft!.id}`);
    expect(roast).toMatchObject({
      number: "R-001", draft: false, chargeGrams: 1000, roastedGrams: 862, chargeC: null, firstCrackTempC: 199, evidence: { mode: "FOLLOWED", observations: [] }, dryEndSeconds: 292, firstCrackSeconds: 514,
      dropSeconds: 596, colour: { bean: 69, ground: null }, sourceKind: "PLAN",
    });
    expect(roast.rows.map((r) => r.why)).toEqual(["", "", "", "", ""]);
    expect(roast.rows[4]!.time).toEqual({ kind: "FC", seconds: 80 });
    const plan = await call<Plan>("GET", `/api/plans/${roast.planId}`);
    expect(plan.roastId).toBe(roast.id);
    expect(plan.sourceKind).toBe("DEFAULT");
  });

  it("keeps a phone confirmation separate from actual readings and saves a sparse BT", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)", media: query, addEventListener: () => {}, removeEventListener: () => {},
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    const plan = await call<Plan>("POST", "/api/plans", {
      lotId: lot.id, roasterId: roaster.id, grams: 500, plannedFor: null, sourceKind: "BLANK",
      sourceRoastId: null, sourceRows: [], chargeC: 192, rows: sheet(roaster),
    });
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: plan.id, planRevision: plan.revision, lotId: lot.id, roasterId: roaster.id,
      chargeGrams: 500, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
    });
    const { router } = renderApp(`/roasts/${draft.id}/record`);
    const follow = await screen.findByRole("button", { name: "Followed the plan" });
    await user.click(follow);
    expect(follow).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Actual charge · °C")).toHaveValue("");
    await user.type(screen.getByLabelText("Actual charge · °C"), "191");
    await user.click(screen.getByRole("button", { name: "Some settings known" }));
    await user.click(screen.getByRole("button", { name: "Add observation" }));
    await user.type(screen.getByLabelText("BT · °C"), "175");
    await user.click(screen.getByRole("button", { name: "Unknown" }));
    await user.click(screen.getByRole("button", { name: "Save roast" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${draft.id}`));
    expect(await call("GET", `/api/roast-records/${draft.id}`)).toMatchObject({
      chargeC: 191, rows: [], dryEndTempC: null, firstCrackTempC: null,
      evidence: { mode: "UNKNOWN", states: { chargeC: "CONFIRMED" }, observations: [{ btC: 175, seconds: null }] },
    });
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).chargeC).toBe(192);
  });

  it("offers an unplanned choice for ambiguous plans and retries a lost response verbatim", async () => {
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    for (const grams of [1000, 800]) await call("POST", "/api/plans", {
      lotId: lot.id, roasterId: roaster.id, grams, plannedFor: null, sourceKind: "BLANK",
      sourceRoastId: null, sourceRows: [], chargeC: 192, rows: sheet(roaster),
    });
    const realSave = api.createRoastRecord;
    const saves = vi.spyOn(api, "createRoastRecord").mockImplementationOnce(async body => {
      await realSave(body);
      throw new Error("Lost response");
    });
    onTestFinished(() => saves.mockRestore());
    const { router } = renderApp(`/record?lotId=${lot.id}`);
    const save = await screen.findByRole("button", { name: "Save roast" });
    await user.click(save);
    expect(saves).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText("Plan for this batch"), "");
    await user.click(save);
    expect(await screen.findByText("Lost response")).toBeInTheDocument();
    await user.click(save);
    await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
    expect(saves.mock.calls[0]).toEqual(saves.mock.calls[1]);
    expect(saves.mock.calls[0]![0]).toMatchObject({ planId: null, requestId: expect.any(String) });
    expect((await api.openPlans())).toHaveLength(2);
    expect(await api.draftRoasts()).toHaveLength(1);
  });

  it("deletes a draft, which puts its weight back", async () => {
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
    });
    const { router } = renderApp(`/roasts/${draft.id}/record`);
    const remove = await screen.findByRole("button", { name: "Delete draft" });
    expect(screen.queryByRole("button", { name: "Followed the plan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Followed with changes" })).toBeNull();
    await user.click(remove);
    expect(screen.getByText("Delete R-001? Its 1000 g go back to Rwanda Inzovu Peaberry.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).stockGrams).toBe(10000);
  });

  it("fills blank steps with the stage above once a later step gets a stage", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    renderApp(`/plans/new?lotId=${lot.id}`);
    const stages = async () => (await screen.findAllByRole("combobox", { name: "Stage" })) as HTMLInputElement[];
    await user.clear((await stages())[1]!);
    await user.clear((await stages())[2]!);
    expect((await stages()).map((input) => input.value)).toEqual(["Charge", "", "", "First crack", "Drop"]);
    await user.type((await stages())[2]!, "Maillard");
    expect((await stages()).map((input) => input.value)).toEqual(["Charge", "Charge", "Maillard", "First crack", "Drop"]);
    expect((await stages())[0]).toHaveAttribute("list");
  });

  it("moves a step up or down the plan's run sheet", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { router } = renderApp(`/plans/new?lotId=${lot.id}`);

    expect(await screen.findByRole("button", { name: "Move Charge up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Drop down" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move Maillard up" }));
    expect(screen.getAllByRole("combobox", { name: "Stage" }).map((input) => (input as HTMLInputElement).value))
      .toEqual(["Charge", "Maillard", "Dry end", "First crack", "Drop"]);
    await user.click(screen.getByRole("button", { name: "Move Maillard down" }));
    await user.click(screen.getByRole("button", { name: "Move Charge down" }));

    await user.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
    const { plans } = await call<{ plans: Plan[] }>("GET", `/api/plans?lotId=${lot.id}`);
    expect(plans[0]!.rows.map((r) => r.stage)).toEqual(["Dry end", "Charge", "Maillard", "First crack", "Drop"]);
  });

  it("lays each step out in two lines on a phone, with every control in view", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)", media: query, addEventListener: () => {}, removeEventListener: () => {},
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const { lot } = await setUp();
    renderApp(`/plans/new?lotId=${lot.id}`);

    const list = await screen.findByRole("list", { name: "Run sheet" });
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const steps = within(list).getAllByRole("listitem");
    expect(steps).toHaveLength(5);
    const maillard = within(steps[2]!);
    expect(maillard.getByRole("textbox", { name: "Heat" })).toHaveValue("65");
    expect(maillard.getByRole("textbox", { name: "Watch for" })).toHaveAttribute("placeholder", "Watch for");
    expect(maillard.getByRole("button", { name: "Remove Maillard" })).toBeInTheDocument();
    expect(maillard.queryByRole("button", { name: "Move Maillard up" })).not.toBeInTheDocument();
  });

  it("starts a plan from an earlier roast, taking its steps, charge, roaster and batch size", async () => {
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    const other = await call<Lot>("POST", "/api/green-lots", {
      name: "Guji Natural", origin: "Ethiopia", region: null, variety: null, altitudeMinM: null, altitudeMaxM: null, supplier: null,
      cropYear: null, receivedDate: null, process: "Natural", receivedGrams: null, densityGramsPerLitre: null, moisturePct: null,
    });
    const roastOn = async (roastDate: string, chargeC: number, maillardHeat: number, chargeGrams = 1000, lotId = lot.id) => {
      const draft = await call<RoastRecord>("POST", "/api/roast-records", {
        planId: null, lotId, roasterId: roaster.id, chargeGrams, roastDate, roastedAt: `${roastDate}T10:00:00Z`,
      });
      const rows = sheet(roaster).map((row) => ({ ...row, why: "", ...(row.id === "maillard" ? { settings: { ...row.settings, [roaster.controls[0]!.id]: maillardHeat } } : {}) }));
      return call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
        roastedGrams: chargeGrams * 0.86, dropTempC: 201, dryEndSeconds: 290, firstCrackSeconds: 520, dropSeconds: 600, chargeGrams, chargeC,
        colour: { bean: null, ground: null }, sourceKind: "BLANK", sourceRows: [], rows, notes: "", finish: true,
      });
    };
    await roastOn("2026-11-14", 210, 62, 800);
    const latest = await roastOn("2026-11-15", 212, 58);
    await roastOn("2026-11-16", 205, 50, 500, other.id);
    const { router } = renderApp(`/plans/new?lotId=${lot.id}`);

    const startFrom = within(await screen.findByRole("radiogroup", { name: "Start from" }));
    expect(screen.queryByRole("radiogroup", { name: "Batch" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Roaster" })).not.toBeInTheDocument();
    expect(startFrom.getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "R-002 · 15 Nov1000 g · Not cupped yet", "R-001 · 14 Nov800 g · Not cupped yet", "R-003 · 16 NovGuji Natural · 500 g · Not cupped yet",
      "Machine default · 1000 gKaleido M10", "Blank sheet",
    ]);
    await user.click(startFrom.getByRole("radio", { name: /R-001/ }));
    await user.click(await screen.findByRole("button", { name: "Use source roaster and size" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Plan · 800 g" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Charge °C")).toHaveValue("210"));
    await user.click(startFrom.getByRole("radio", { name: /R-002/ }));
    await user.click(await screen.findByRole("button", { name: "Use source roaster and size" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Plan · 1000 g" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Charge °C")).toHaveValue("212"));
    expect(startFrom.getByRole("radio", { name: /R-002/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getAllByRole("textbox", { name: "Heat" })[2]).toHaveValue("58");

    const heat = screen.getAllByRole("textbox", { name: "Heat" })[2]!;
    await user.clear(heat);
    await user.type(heat, "60{Enter}");
    expect(await screen.findByText("Heat: 58 → 60")).toBeInTheDocument();
    expect(screen.getByText("changes vs. R-002")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
    expect(await screen.findByText("1000 G · FROM R-002")).toBeInTheDocument();
    const { plans } = await call<{ plans: Plan[] }>("GET", `/api/plans?lotId=${lot.id}`);
    expect(plans[0]).toMatchObject({ sourceKind: "ROAST", sourceRoastId: latest.id, chargeC: 212 });
  });

  it("marks which step stands for each milestone, and saves the marks with the plan", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { router } = renderApp(`/plans/new?lotId=${lot.id}`);

    expect(screen.queryByRole("group", { name: "Milestone steps" })).not.toBeInTheDocument();
    const mark = (step: string) => screen.getByRole("combobox", { name: `Milestone for ${step}` });
    expect(await screen.findByRole("combobox", { name: "Milestone for 8:36 · First crack" })).toHaveDisplayValue("First crack");
    await user.selectOptions(mark("6:30 · Maillard"), "First crack");
    expect(mark("6:30 · Maillard")).toHaveDisplayValue("First crack");
    expect(mark("8:36 · First crack")).toHaveDisplayValue("No milestone");
    expect(screen.getAllByText("◆ First crack")).toHaveLength(1);
    await user.selectOptions(mark("4:45 · Dry end"), "No milestone");

    await user.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
    const { plans } = await call<{ plans: Plan[] }>("GET", `/api/plans?lotId=${lot.id}`);
    expect(plans[0]!.rows.map((r) => [r.stage, r.milestone])).toEqual([
      ["Charge", null], ["Dry end", null], ["Maillard", "FIRST_CRACK"], ["First crack", null], ["Drop", "DROP"],
    ]);
  });

  it("shows the lot with its stock, saved profile, plan and roasts", async () => {
    const { lot, roaster } = await setUp();
    const plan = await call<Plan>("POST", "/api/plans", {
      lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: "2026-12-12", sourceKind: "DEFAULT",
      sourceRoastId: null, sourceRows: sheet(roaster), chargeC: 214, rows: sheet(roaster),
    });
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-05", roastedAt: "2026-12-05T10:00:00Z",
    });
    const roast = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
      roastedGrams: 862, dropTempC: 201, dryEndSeconds: 290, firstCrackSeconds: 520, dropSeconds: 590, chargeGrams: 1000, chargeC: 214,
      colour: { bean: null, ground: null }, sourceKind: "BLANK", sourceRows: [], rows: [], notes: "", finish: true,
    });
    await call("PUT", `/api/roast-records/${roast.id}/profile`);

    renderApp(`/green-lots/${lot.id}`);
    expect(await screen.findByRole("heading", { level: 1, name: /Rwanda Inzovu Peaberry/ })).toBeInTheDocument();
    expect(screen.getByText("Rwanda Inzovu Peaberry · Washed · 2025/26 crop")).toBeInTheDocument();
    expect(screen.getByText("9.0 of 10.0 kg")).toBeInTheDocument();
    expect(screen.getByText("10.0 kg received · 1.0 kg roasted")).toBeInTheDocument();
    expect(screen.getByText("14 Oct 2026")).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded")).toHaveLength(4);
    expect(screen.getByText("FROM R-001")).toBeInTheDocument();
    expect(screen.queryByText(/No saved profile yet/)).not.toBeInTheDocument();
    expect(screen.queryByText("800 g")).not.toBeInTheDocument();
    expect(screen.getByText("12.12")).toBeInTheDocument();
    expect(screen.getByText("1000 G · FROM MACHINE DEFAULT")).toBeInTheDocument();
    expect(screen.getByText("Charge 214 °C · target drop FC+1:20")).toBeInTheDocument();
    expect(plan.roastId).toBeNull();
    for (const link of within(screen.getByRole("main")).getAllByRole("link", { name: "Record roast" })) expect(link).toHaveAttribute("href", `/record?lotId=${lot.id}`);
    const table = within(screen.getByRole("table"));
    expect(table.getByRole("link", { name: "R-001" })).toBeInTheDocument();
    expect(table.getByText("11.9%")).toBeInTheDocument();
  });

  it("says so when a lot does not exist, with a way to try again", async () => {
    renderApp("/green-lots/lot-nope");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No lot lot-nope.");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("starts Plan a roast on the newest lot, with the lot open to change", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { router } = renderApp("/roasters");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    await user.click(nav.getByRole("link", { name: "Plan a roast" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/plans/new"));
    expect(router.state.location.search).toMatchObject({ lotId: lot.id });
    expect(await screen.findByRole("combobox", { name: "Lot" })).toHaveValue(lot.id);
  });

  it("records a roast from the tab bar with no lot picked until you pick one", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/record");
    expect(await screen.findByRole("heading", { level: 1, name: "Record roast" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Rwanda Inzovu Peaberry/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Pick the lot this roast came from.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save roast" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Pick the green lot this roast came from.");
    expect((await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records?drafts=1")).roasts).toEqual([]);
    await user.click(screen.getByRole("radio", { name: /Rwanda Inzovu Peaberry/ }));
    expect(screen.getByText("Saving takes 1000 g off Rwanda Inzovu Peaberry.")).toBeInTheDocument();
  });

  it("links to Batches pending info from the roast log, with how many are waiting", async () => {
    const { lot, roaster } = await setUp();
    const first = renderApp("/");
    expect(await screen.findByRole("link", { name: "Batches pending info · none →" })).toHaveAttribute("href", "/pending");
    first.unmount();
    await call("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-05", roastedAt: "2026-12-05T10:00:00Z",
    });
    renderApp("/");
    expect(await screen.findByRole("link", { name: /1 batch pending info/ })).toHaveAttribute("href", "/pending");
  });

  it("lists the lots under Green lots, and opens the one you pick", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { router } = renderApp("/green-lots");
    await waitFor(() => expect(router.state.location.pathname).toBe("/lots"));
    expect(await screen.findByRole("heading", { level: 1, name: "Green lots" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "In stock · 1" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("link", { name: new RegExp(`^${lot.name}`) }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
  });
});

it("authors a manual BT plan, checks the controls and opens its saved read-only sheet", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const { router } = renderApp(`/plans/new?lotId=${lot.id}`);
  await user.click(await screen.findByRole("radio", { name: "Blank sheet" }));
  await user.click(screen.getByRole("button", { name: "Edit BT and event triggers" }));
  await user.selectOptions(screen.getByLabelText("Calibration slot"), roaster.sizes.find(s => s.grams === 500)!.slotId!);
  await user.type(screen.getByLabelText("Charge °C"), "201");
  await user.type(screen.getByLabelText("Hard drop limit · °C"), "208");
  await user.selectOptions(screen.getByLabelText("Objective"), "New objective");
  await user.type(screen.getByLabelText("Objective label"), "Mature Brazil");
  const notes = "Check displayed units.\nHold until the next cue.";
  await user.type(screen.getByLabelText("Sheet notes"), notes);
  const add = () => user.click(screen.getByRole("button", { name: "Add step" }));
  await add();
  await user.type(screen.getByLabelText("Heat %"), "70");
  await user.type(screen.getByLabelText("Air %"), "40");
  const drum = screen.getByLabelText("Drum rpm");
  await user.type(drum, "65");
  expect(screen.getByText(/Drum cannot use 65/)).toBeInTheDocument();
  await user.clear(drum);
  await user.type(drum, "60");
  await add();
  await user.type(screen.getByLabelText("Rising BT · °C"), "168");
  await add();
  await user.selectOptions(screen.getAllByLabelText("Trigger")[2]!, "FC");
  await user.type(screen.getByLabelText("After FC · s"), "64");
  await user.selectOptions(screen.getAllByLabelText("Milestone")[2]!, "DROP");
  await user.click(screen.getByRole("button", { name: "Save plan" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
  await user.click(await screen.findByRole("link", { name: "Edit plan" }));
  await user.click(await screen.findByRole("button", { name: "View sheet" }));
  const view = within(screen.getByRole("dialog", { name: "Saved run sheet" }));
  expect(view.getByText(/Drop by 208/)).toBeInTheDocument();
  expect(view.getByText(/Check displayed units/).textContent).toBe(notes);
  expect(view.getByRole("radio", { name: "Changes only" })).toBeChecked();
  expect(view.queryByText(/168 °C/)).toBeNull();
  await user.click(view.getByRole("radio", { name: "All checkpoints" }));
  expect(view.getByText(/168 °C/)).toBeInTheDocument();
  expect(view.getByText(/Early first crack/)).toBeInTheDocument();
  expect(view.getByText(/FC\+1:04/)).toBeInTheDocument();
  expect(view.queryByRole("textbox")).toBeNull();
  await user.click(view.getByRole("button", { name: "Back to plan" }));
  expect(screen.getByLabelText("Sheet notes")).toHaveValue(notes);
});

it("turns a guide into a saved BT instruction without saving the other guides", async () => {
  const user = userEvent.setup();
  const { lot } = await setUp();
  const { router } = renderApp(`/plans/new?lotId=${lot.id}`);
  await user.click(await screen.findByRole("radio", { name: "Blank sheet" }));
  await user.click(screen.getByRole("button", { name: "Edit BT and event triggers" }));
  await user.type(screen.getByLabelText("Charge °C"), "201");
  await user.selectOptions(screen.getByLabelText("Checkpoint pattern"), "5-058");
  const start = screen.getByLabelText("Grid start · °C");
  await user.clear(start);
  await user.type(start, "165");
  await user.click(screen.getByRole("button", { name: "Generate checkpoints" }));
  const first = within(screen.getByRole("listitem", { name: /Step 1 · Charge/ }));
  await user.type(first.getByLabelText("Heat %"), "70");
  await user.type(first.getByLabelText("Air %"), "40");
  await user.type(first.getByLabelText("Drum rpm"), "60");
  const cue = within(screen.getByRole("listitem", { name: /Checkpoint .*178/ }));
  await user.type(cue.getByLabelText("Heat %"), "55");
  await user.click(screen.getByRole("radio", { name: "Changes only" }));
  expect(screen.queryByRole("listitem", { name: /Checkpoint/ })).toBeNull();
  expect(screen.getAllByLabelText("Heat %")[1]).toHaveValue(55);
  await user.click(screen.getByRole("button", { name: "Add step" }));
  await user.selectOptions(screen.getAllByLabelText("Trigger")[2]!, "FC");
  await user.type(screen.getByLabelText("After FC · s"), "64");
  await user.selectOptions(screen.getAllByLabelText("Milestone")[2]!, "DROP");
  await user.click(screen.getByRole("button", { name: "Save plan" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
  const link = await screen.findByRole("link", { name: "Edit plan" });
  const saved = await call<Plan>("GET", "/api" + link.getAttribute("href"));
  expect(saved.rows).toHaveLength(3);
  expect(saved.rows[1]!.time).toMatchObject({ kind: "BT", c: 178 });
  expect(saved.sheet?.checkpoints).toEqual({ pattern: "5-058", startC: 165, endC: 198 });
});


it("records optional crossings and session context without attesting execution", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const roast = await call<RoastRecord>("POST", "/api/roast-records", {
    planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 500,
    roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
  });
  const { router } = renderApp(`/roasts/${roast.id}/record`);
  await user.click(await screen.findByText("Rising BT observations · optional"));
  await user.type(screen.getByLabelText("165 °C rising seconds"), "270");
  expect(screen.getByLabelText("165 °C reliability")).toHaveValue("ESTIMATED");
  await user.selectOptions(screen.getByLabelText("165 °C reliability"), "CONFIRMED");
  await user.type(screen.getByLabelText("165 °C rising seconds"), "{Backspace}0");
  expect(screen.getByLabelText("165 °C reliability")).toHaveValue("ESTIMATED");
  await user.selectOptions(screen.getByLabelText("165 °C reliability"), "CONFIRMED");
  await user.type(screen.getByLabelText("175 °C rising seconds"), "320");
  await user.click(screen.getByText("Session context · optional"));
  await user.type(screen.getByLabelText("Session ID"), "test morning");
  await user.type(screen.getByLabelText("Batch position"), "3");
  await user.type(screen.getByLabelText("Previous drop to charge · s"), "480");
  await user.click(screen.getByRole("button", { name: "Save roast" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${roast.id}`));
  const result = await call<RoastRecord>("GET", "/api/roast-records/" + roast.id);
  expect(result).toMatchObject({ chargeC: null, realCompleted: true, rows: [], evidence: {
    mode: "UNKNOWN", session: { id: "test morning", position: 3, gapSeconds: 480 },
    observations: [
      { crossing: "RISING", btC: 165, seconds: 270, state: "CONFIRMED" },
      { crossing: "RISING", btC: 175, seconds: 320, state: "ESTIMATED" },
    ],
  } });
  expect(await screen.findByText("≈ 5:20")).toBeInTheDocument();
});

it("attributes an individual historical reading to the selected photo without verifying the plan", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const draft = await call<RoastRecord>("POST", "/api/roast-records", {
    planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 500,
    roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
  });
  const upload = await app().handle(new Request(`http://local/api/roasts/${draft.id}/attachments?kind=CURVE_SCREENSHOT`, {
    method: "POST", body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    headers: { "content-type": "image/jpeg", "x-artifact-filename": "screen.jpg" },
  }));
  expect(upload.status).toBe(200);
  const { router } = renderApp(`/roasts/${draft.id}/record`);
  await user.type(await screen.findByLabelText("First crack BT · °C"), "195");
  await user.click(screen.getByText(/Review readings against photo/));
  await user.selectOptions(screen.getByLabelText("First crack BT photo review"), "CONFIRMED");
  await user.click(screen.getByRole("button", { name: "Save roast" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${draft.id}`));
  const saved = await call<RoastRecord>("GET", "/api/roast-records/" + draft.id);
  expect(saved.photoId).toBeTruthy();
  expect(saved).toMatchObject({ chargeC: null, rows: [], firstCrackTempC: 195, dryEndSeconds: null,
    evidence: { mode: "UNKNOWN", states: { firstCrackTempC: "CONFIRMED" }, sourceRefs: { firstCrackTempC: "photo:" + saved.photoId } } });
});
