import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { api } from "../../../shared/api/client";
import { http, HttpResponse } from "msw";
import { renderApp } from "../../../test/render";
import { server } from "../../../test/server";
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
    expect(screen.getByRole("radio", { name: /Roaster default for this size · 1000 g/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/First roast of this lot/)).toBeInTheDocument();
    expect(screen.getByLabelText("Charge BT · °C")).toHaveValue("214");
    const heat = screen.getByRole("textbox", { name: "Heat % · 6:30" });
    await user.clear(heat);
    await user.type(heat, "60");
    expect(await screen.findByRole("textbox", { name: "Heat %, changed from 65 · 6:30" })).toHaveValue("60");
    expect(screen.getByText("Heat: 65 → 60")).toBeInTheDocument();
    expect(screen.getByText(/change from roaster default for this size/)).toBeInTheDocument();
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
    expect(screen.getByRole("combobox", { name: "Coffee" })).toHaveValue(lot.id);
    expect(screen.getByRole("radio", { name: "1000 g" })).toHaveAttribute("aria-checked", "false");
    const testPlan = screen.getByRole("combobox", { name: "Test plan" });
    await user.selectOptions(testPlan, within(testPlan).getAllByRole("option")[1]!);
    expect(screen.getByText("Test plan")).toBeInTheDocument();
    expect(screen.getByLabelText("Green in · g")).toHaveValue("1000");
    expect(screen.getByText(/Stock after this roast: 9.00 kg/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Not sure what was followed · check at end of day" }));
    expect(await screen.findByRole("heading", { level: 1, name: "R-001 saved" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Record next roast" }));
    expect(await screen.findByText("R-002 · 2nd roast today")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Back to roasts to finish" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
    expect(await screen.findByRole("heading", { level: 1, name: "Roasts to finish" })).toBeInTheDocument();
    expect(screen.getByText("Needs weight")).toBeInTheDocument();
    expect(screen.getByText(/ · 1 roast · 1 needs roasted weight$/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Roasted weight · g")).toBeNull();
    expect(screen.getByRole("link", { name: "Finish details · 1" })).toBeInTheDocument();
    const [draft] = (await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records?drafts=1")).roasts;

    await user.click(screen.getByRole("link", { name: /R-001/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "R-001" })).toBeInTheDocument();
    const weight = screen.getByLabelText("Roasted weight · g");
    await user.type(weight, "1000");
    await user.click(screen.getByRole("button", { name: "Save & finish later" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Roasted weight must be less than 1000 g.");
    await user.clear(weight);
    await user.type(weight, "862");
    expect(screen.getByLabelText("Actual charge BT · °C")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Not recorded" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Followed the plan" }));
    expect(screen.getByLabelText("Actual charge BT · °C")).toHaveValue("");
    await user.type(screen.getByLabelText("First crack BT · °C"), "199");
    expect(screen.getByRole("link", { name: /^Roasts to finish \/ Rwanda Inzovu Peaberry · plan for \d\d [A-Z][a-z]{2} \/$/ })).toBeInTheDocument();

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
    expect(await screen.findByText("No roasts to finish.")).toBeInTheDocument();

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

  it("saves an edit to a plan roast that an import marked as a hand-typed sheet", async () => {
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    const rows = sheet(roaster);
    const plan = await call<Plan>("POST", "/api/plans", {
      lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: "2026-12-10", sourceKind: "BLANK", sourceRoastId: null,
      sourceRows: [], chargeC: 213, rows,
    });
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: plan.id, planRevision: plan.revision, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000,
      roastDate: "2026-12-10", roastedAt: "2026-12-10T10:00:00Z",
    });
    await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
      roastedGrams: 860, dropTempC: 202, dryEndSeconds: 286, firstCrackSeconds: 522, dropSeconds: 600, chargeGrams: 1000, chargeC: 213,
      colour: { bean: null, ground: null }, sourceKind: "PLAN", sourceRows: plan.rows, rows: plan.rows.map((r) => ({ ...r, why: "" })),
      notes: "", finish: true, review: { mode: "FOLLOWED", states: {}, observations: [] },
    });
    const { DatabaseSync } = await import("node:sqlite");
    const raw = new DatabaseSync(app().paths.databasePath);
    raw.prepare("UPDATE roast_core SET execution_json = json_set(execution_json, '$.completeManualSheet', json('true')) WHERE roast_id = ?").run(draft.id);
    raw.close();

    const { router } = renderApp(`/roasts/${draft.id}/record`);
    await user.type(await screen.findByLabelText("Whole bean"), "71");
    await user.click(screen.getByRole("button", { name: "Save roast" }));
    await waitFor(() => expect(router.state.location.pathname).not.toBe(`/roasts/${draft.id}/record`));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await call<RoastRecord>("GET", `/api/roast-records/${draft.id}`)).colour).toEqual({ bean: 71, ground: null });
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
    expect(screen.getByLabelText("Actual charge BT · °C")).toHaveValue("");
    await user.type(screen.getByLabelText("Actual charge BT · °C"), "191");
    await user.click(screen.getByRole("button", { name: "Only know some settings" }));
    await user.click(screen.getByRole("button", { name: "Add reading" }));
    await user.type(screen.getByLabelText("BT · °C"), "175");
    await user.click(screen.getByRole("button", { name: "Not recorded" }));
    await user.click(screen.getByRole("checkbox", { name: "No roasted weight taken" }));
    await user.click(screen.getByRole("button", { name: "Save roast" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${draft.id}`));
    expect(await call("GET", `/api/roast-records/${draft.id}`)).toMatchObject({
      chargeC: 191, rows: [], dryEndTempC: null, firstCrackTempC: null,
      evidence: { mode: "UNKNOWN", states: { chargeC: "CONFIRMED" }, observations: [{ btC: 175, seconds: null }] },
    });
    expect((await call<Plan>("GET", `/api/plans/${plan.id}`)).chargeC).toBe(192);
  });

  it("follows the batch size table unless a test plan is picked, and retries a lost response verbatim", async () => {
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
    renderApp(`/record?lotId=${lot.id}`);
    const save = await screen.findByRole("button", { name: "Save R-001" });
    expect(screen.getByRole("combobox", { name: "Test plan" })).toHaveValue("");
    await user.click(screen.getByRole("radio", { name: "1000 g" }));
    await user.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("Lost response");
    await user.click(screen.getByRole("button", { name: "Save R-001" }));
    expect(await screen.findByRole("heading", { level: 1, name: "R-001 saved" })).toBeInTheDocument();
    expect(saves.mock.calls[0]).toEqual(saves.mock.calls[1]);
    expect(saves.mock.calls[0]![0]).toMatchObject({ planId: null, followed: "TABLE", requestId: expect.any(String) });
    expect((await api.openPlans())).toHaveLength(2);
    expect(await api.draftRoasts()).toHaveLength(1);
  });

  it("links a visitor's pending card to the read-only roast", async () => {
    server.use(http.get("*/api/session", () => HttpResponse.json({ canEdit: false })));
    const { lot, roaster } = await setUp();
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
    });
    renderApp("/pending");
    expect(await screen.findByRole("link", { name: /R-001/ })).toHaveAttribute("href", `/roasts/${draft.id}`);
  });

  it("groups weights together and each roast moment's time with its BT", async () => {
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
    });
    renderApp(`/roasts/${draft.id}/record`);
    const weights = await screen.findByRole("region", { name: "Weights" });
    for (const label of ["Green weight · g", "Roasted weight · g"]) expect(within(weights).getByLabelText(label)).toBeInTheDocument();
    expect(within(weights).getByText("Not weighed")).toBeInTheDocument();
    expect(weights).toHaveStyle({ flex: "1 1 100%" });
    expect(screen.getByText("Machine settings only. Times and temperatures go in Roast milestones.")).toBeInTheDocument();
    const moments = screen.getByRole("region", { name: "Roast milestones" });
    const after = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const how = screen.getByRole("region", { name: "How you roasted it" });
    expect(how).toContainElement(screen.getByRole("region", { name: "Did you follow the plan" }));
    expect(within(how).getByRole("heading", { level: 3, name: "Steps you used" })).toBeInTheDocument();
    expect(after(moments, weights) && after(weights, how)).toBe(true);
    expect(after(how, screen.getByText("Time at each BT · optional"))).toBe(true);
    for (const label of ["Actual charge BT · °C", "Turning point time", "Turning point BT · °C", "Dry end", "Dry end BT · °C",
      "First crack", "First crack BT · °C", "Drop", "Drop BT · °C"]) expect(within(moments).getByLabelText(label)).toBeInTheDocument();

    for (const label of ["Actual charge BT · °C", "Turning point BT · °C", "Dry end BT · °C", "Drop BT · °C"])
      expect(within(moments).getByLabelText(label).closest("label")!.parentElement!.parentElement).toHaveStyle({ alignItems: "start" });
    for (const label of ["Actual charge BT · °C", "Turning point BT · °C", "Dry end BT · °C", "First crack BT · °C", "Drop BT · °C"])
      expect(within(moments).getByLabelText(label)).toHaveStyle({ fontSize: "30px", height: "60px" });
    const roasted = within(weights).getByLabelText("Roasted weight · g");
    await user.type(roasted, "abc");
    expect(within(weights).queryByText("Not weighed")).toBeNull();
    await user.clear(roasted);
    expect(within(weights).getByText("Not weighed")).toBeInTheDocument();
    await user.type(within(moments).getByLabelText("Turning point time"), "0:58");
    await user.type(within(moments).getByLabelText("Turning point BT · °C"), "94");
    await user.type(within(moments).getByLabelText("Drop BT · °C"), "210");
    await user.click(screen.getByRole("button", { name: "Save & finish later" }));
    await waitFor(async () => expect(await call<RoastRecord>("GET", `/api/roast-records/${draft.id}`))
      .toMatchObject({ turningPointSeconds: 58, turningPointTempC: 94, dropTempC: 210, draft: true }));
  });

  it("finishes a roast with no roasted weight only when told none was taken, and shows it as Not weighed", async () => {
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
    });
    const { router } = renderApp(`/roasts/${draft.id}/record`);
    await user.click(await screen.findByRole("button", { name: "Save roast" }));
    expect(await screen.findByText("Enter the roasted weight, or tick No roasted weight taken.")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "No roasted weight taken" }));
    await user.click(screen.getByRole("button", { name: "Save roast" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${draft.id}`));
    expect(await call<RoastRecord>("GET", `/api/roast-records/${draft.id}`)).toMatchObject({ draft: false, roastedGrams: null, weightNotTaken: true });
    expect(await screen.findByText("Not weighed")).toBeInTheDocument();

    await router.navigate({ to: "/" });
    const selected = await screen.findByRole("complementary", { name: "Selected roast" });
    expect(within(selected).getByText("Not weighed")).toBeInTheDocument();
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
    expect(screen.queryByRole("button", { name: "Changed some steps" })).toBeNull();
    await user.click(remove);
    expect(screen.getByText("Delete R-001? Its 1000 g go back to Rwanda Inzovu Peaberry.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).stockGrams).toBe(10000);
  });

  /** Opens a step from its trigger button, and returns the dialog. */
  const openStep = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(await screen.findByRole("button", { name: `Edit ${name}` }));
    return within(screen.getByRole("dialog"));
  };

  it("fills blank steps with the stage above once a later step gets a stage", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    renderApp(`/plans/new?lotId=${lot.id}`);
    let step = await openStep(user, "4:45");
    await user.clear(step.getByLabelText("Stage"));
    await user.click(step.getByRole("button", { name: "Apply changes" }));
    step = await openStep(user, "6:30");
    await user.clear(step.getByLabelText("Stage"));
    await user.click(step.getByRole("button", { name: "Apply changes" }));
    step = await openStep(user, "6:30");
    await user.type(step.getByLabelText("Stage"), "Maillard");
    await user.click(step.getByRole("button", { name: "Apply changes" }));
    const stage = (label: string) => screen.getByRole("listitem", { name: label }).querySelector(".plan-stage")?.textContent;
    expect(stage("Step 2 · 4:45")).toBe("Charge");
    expect(stage("Step 3 · 6:30")).toBe("Maillard");
  });

  it("moves a step earlier or later from its dialog", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { router } = renderApp(`/plans/new?lotId=${lot.id}`);

    let step = await openStep(user, "0:00");
    expect(step.getByRole("button", { name: "Move step earlier" })).toBeDisabled();
    await user.click(step.getByRole("button", { name: "Cancel" }));
    step = await openStep(user, "Drop at FC+1:20");
    expect(step.getByRole("button", { name: "Move step later" })).toBeDisabled();
    await user.click(step.getByRole("button", { name: "Cancel" }));
    await user.click((await openStep(user, "6:30")).getByRole("button", { name: "Move step earlier" }));
    expect(within(screen.getByRole("list", { name: "Run sheet" })).getAllByRole("listitem").map((li) => li.getAttribute("aria-label")))
      .toEqual(["Step 1 · 0:00", "Step 2 · 6:30", "Step 3 · 4:45", "Step 4 · 8:36", "Step 5 · Drop at FC+1:20"]);
    await user.click((await openStep(user, "6:30")).getByRole("button", { name: "Move step later" }));
    await user.click((await openStep(user, "0:00")).getByRole("button", { name: "Move step later" }));

    await user.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
    const { plans } = await call<{ plans: Plan[] }>("GET", `/api/plans?lotId=${lot.id}`);
    expect(plans[0]!.rows.map((r) => r.stage)).toEqual(["Dry end", "Charge", "Maillard", "First crack", "Drop"]);
  });

  it("keeps every control of a step on one line on a phone, with a way to remove it", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)", media: query, addEventListener: () => {}, removeEventListener: () => {},
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const user = userEvent.setup();
    const { lot } = await setUp();
    renderApp(`/plans/new?lotId=${lot.id}`);

    const list = await screen.findByRole("list", { name: "Run sheet" });
    expect(screen.queryByRole("table", { name: "Run sheet" })).not.toBeInTheDocument();
    const steps = within(list).getAllByRole("listitem");
    expect(steps).toHaveLength(5);
    const maillard = within(steps[2]!);
    expect(maillard.getByRole("textbox", { name: "Heat % · 6:30" })).toHaveValue("65");
    expect(maillard.getByRole("textbox", { name: "Air % · 6:30" })).toHaveAttribute("placeholder", "30");
    expect(maillard.getByRole("textbox", { name: "Drum rpm · 6:30" })).toHaveAttribute("placeholder", "?");
    await user.click(maillard.getByRole("button", { name: "Remove 6:30" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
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

    // With history, the starting sheet shows as one line until Change is chosen.
    expect(await screen.findByText("Starting sheet")).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Start from" })).not.toBeInTheDocument();
    const change = () => user.click(screen.getByRole("button", { name: "Change" }));
    await change();
    const startFrom = within(screen.getByRole("radiogroup", { name: "Start from" }));
    expect(screen.queryByRole("combobox", { name: "Roaster" })).not.toBeInTheDocument();
    expect(startFrom.getAllByRole("radio").slice(0, 4).map((r) => r.textContent)).toEqual([
      "R-002 · 15 Nov1000 g · Not cupped yet", "R-001 · 14 Nov800 g · Not cupped yet",
      "Roaster default for this size · 1000 gKaleido M10", "Blank sheetWrite your own steps",
    ]);
    // Other coffees fold away under their own heading.
    expect(startFrom.getByRole("radio", { name: /R-003/ }).closest("details")).toHaveTextContent(/Other coffees and sizes/);
    await user.click(startFrom.getByRole("radio", { name: /R-001/ }));
    await user.click(await screen.findByRole("button", { name: "Use source roaster and size" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Plan · 800 g" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Charge BT · °C")).toHaveValue("210"));
    await change();
    await user.click(screen.getByRole("radio", { name: /R-002/ }));
    await user.click(await screen.findByRole("button", { name: "Use source roaster and size" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Plan · 1000 g" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Charge BT · °C")).toHaveValue("212"));
    expect(screen.getByText("R-002 · 15 Nov")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Heat % · 6:30" })).toHaveValue("58");

    const heat = screen.getByRole("textbox", { name: "Heat % · 6:30" });
    await user.clear(heat);
    await user.type(heat, "60");
    expect(await screen.findByText("Heat: 58 → 60")).toBeInTheDocument();
    expect(screen.getByText(/change from R-002/)).toBeInTheDocument();

    // Picking another start now asks first, and keeping the edits changes nothing.
    await change();
    await user.click(screen.getByRole("radio", { name: /R-001/ }));
    expect(screen.getByRole("alertdialog", { name: "Replace your edits with R-001?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep my edits" }));
    expect(screen.getByRole("textbox", { name: "Heat %, changed from 58 · 6:30" })).toHaveValue("60");
    expect(screen.getByRole("radio", { name: /R-002/ })).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
    expect(await screen.findByText("1000 G · FROM R-002")).toBeInTheDocument();
    const { plans } = await call<{ plans: Plan[] }>("GET", `/api/plans?lotId=${lot.id}`);
    expect(plans[0]).toMatchObject({ sourceKind: "ROAST", sourceRoastId: latest.id, chargeC: 212 });
  });

  it("sets targets next to what earlier roasts of this coffee did, and warns when one is outside them", async () => {
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    const roastOn = async (roastDate: string, dryEndSeconds: number, firstCrackSeconds: number, dropSeconds: number) => {
      const draft = await call<RoastRecord>("POST", "/api/roast-records", {
        planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate, roastedAt: `${roastDate}T10:00:00Z`,
      });
      await call("PUT", `/api/roast-records/${draft.id}`, {
        roastedGrams: 860, dropTempC: 207, dryEndSeconds, firstCrackSeconds, dropSeconds, chargeGrams: 1000, chargeC: 212,
        colour: { bean: null, ground: null }, sourceKind: "BLANK", sourceRows: [], rows: sheet(roaster).map((r) => ({ ...r, why: "" })), notes: "", finish: true,
        review: { mode: "UNKNOWN", observations: [], states: { dryEndSeconds: exact, firstCrackSeconds: exact, dropSeconds: exact } },
      });
    };
    const exact = "CONFIRMED";
    await roastOn("2026-11-14", 290, 520, 600);
    await roastOn("2026-11-15", 280, 515, 590);
    const { router } = renderApp(`/plans/new?lotId=${lot.id}&grams=1000`);

    const table = await screen.findByRole("table", { name: "Targets" });
    const row = (name: string) => within(table).getByRole("rowheader", { name }).closest("tr")!;
    expect(row("Maillard")).toHaveTextContent("3:50–3:55 · 2 roasts");
    expect(row("Development")).toHaveTextContent("1:15–1:20 · 2 roasts");
    await user.type(within(row("Maillard")).getByRole("textbox", { name: "Maillard from" }), "4:10");
    await user.type(within(row("Maillard")).getByRole("textbox", { name: "Maillard to" }), "4:20");
    expect(screen.getByText("Maillard target is 15–25 s above anything this coffee has done. The closest was R-002 at 3:55.")).toBeInTheDocument();
    await user.type(within(row("Development")).getByRole("textbox", { name: "Development from" }), "1:15");
    await user.type(within(row("Development")).getByRole("textbox", { name: "Development to" }), "1:00");
    await user.click(screen.getByRole("button", { name: "Save plan" }));
    expect(await screen.findByText("Check the targets: Development. Use m:ss, with the start of the range first.")).toBeInTheDocument();
    const devTo = within(row("Development")).getByRole("textbox", { name: "Development to" });
    await user.clear(devTo);
    await user.type(devTo, "1:30");

    await user.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
    const { plans } = await call<{ plans: Plan[] }>("GET", `/api/plans?lotId=${lot.id}`);
    expect(plans[0]!.targets).toEqual({ maillard: { low: 250, high: 260 }, development: { low: 75, high: 90 } });
  });

  it("adds to one control across a range of BT steps", async () => {
    const user = userEvent.setup();
    const { lot, roaster } = await setUp();
    const [heat, air, drum] = roaster.controls;
    const at = (c: number, h: number | null): RunSheetRow =>
      ({ id: `b${c}`, time: { kind: "BT", probe: roaster.btProbe ?? "BT", c }, stage: "Maillard", watchFor: "", settings: { [heat!.id]: h, [air!.id]: null, [drum!.id]: null } });
    await call("PUT", `/api/roasters/${roaster.id}/sizes/1000`, { chargeC: 214, rows: [
      { id: "charge", time: { kind: "CHARGE" }, stage: "Charge", watchFor: "", settings: { [heat!.id]: 80, [air!.id]: 20, [drum!.id]: 60 } },
      at(170, 60), at(175, null), at(180, 50), at(190, 45),
    ] });
    renderApp(`/plans/new?lotId=${lot.id}&grams=1000`);
    await user.click(await screen.findByText("Adjust a range"));
    await user.type(screen.getByRole("textbox", { name: "From BT · °C" }), "170");
    await user.type(screen.getByRole("textbox", { name: "To BT · °C" }), "180");
    await user.selectOptions(screen.getByRole("combobox", { name: "Control" }), heat!.id);
    await user.type(screen.getByRole("textbox", { name: "Change by" }), "-5");
    await user.click(screen.getByRole("button", { name: "Apply to sheet" }));
    expect(await screen.findByText(`${heat!.name} −5 on 2 steps from 170 to 180 °C.`)).toBeInTheDocument();
    expect(screen.getByText("Heat: 60 → 55")).toBeInTheDocument();
    expect(screen.getByText("Heat: 50 → 45")).toBeInTheDocument();
    await user.clear(screen.getByRole("textbox", { name: "From BT · °C" }));
    await user.type(screen.getByRole("textbox", { name: "From BT · °C" }), "176");
    await user.clear(screen.getByRole("textbox", { name: "To BT · °C" }));
    await user.type(screen.getByRole("textbox", { name: "To BT · °C" }), "178");
    await user.click(screen.getByRole("button", { name: "Apply to sheet" }));
    expect(await screen.findByText(`No step from 176 to 178 °C sets ${heat!.name}.`)).toBeInTheDocument();
  });

  it("marks which step stands for each milestone, and saves the marks with the plan", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { router } = renderApp(`/plans/new?lotId=${lot.id}`);

    const mark = async (step: string, to: string) => {
      const dialog = await openStep(user, step);
      await user.selectOptions(dialog.getByLabelText("Marks"), to);
      await user.click(dialog.getByRole("button", { name: "Apply changes" }));
    };
    expect(await screen.findByRole("button", { name: "Edit 8:36" })).toHaveTextContent("8:36 · FC");
    await mark("6:30", "First crack");
    expect(screen.getByRole("button", { name: "Edit 6:30" })).toHaveTextContent("6:30 · FC");
    expect(screen.getByRole("button", { name: "Edit 8:36" })).not.toHaveTextContent("FC");
    await mark("4:45", "None");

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
    await call("PUT", `/api/roast-records/${roast.id}/profile`, { name: "V4.3" });

    renderApp(`/green-lots/${lot.id}`);
    expect(await screen.findByRole("heading", { level: 1, name: /Rwanda Inzovu Peaberry/ })).toBeInTheDocument();
    expect(screen.getByText("Rwanda Inzovu Peaberry · Washed · 2025/26 crop")).toBeInTheDocument();
    expect(screen.getByText("9.0 of 10.0 kg")).toBeInTheDocument();
    expect(screen.getByText("10.0 kg received · 1.0 kg roasted")).toBeInTheDocument();
    expect(screen.getByText("14 Oct 2026")).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded")).toHaveLength(4);
    expect(screen.getByText("V4.3")).toBeInTheDocument();
    expect(screen.getByText("FROM R-001")).toBeInTheDocument();
    expect(screen.queryByText(/No saved profile yet/)).not.toBeInTheDocument();
    expect(screen.queryByText("800 g")).not.toBeInTheDocument();
    expect(screen.getByText("12.12")).toBeInTheDocument();
    expect(screen.getByText("1000 G · FROM ROASTER DEFAULT FOR THIS SIZE")).toBeInTheDocument();
    expect(screen.getByText("Charge BT 214 °C · target drop FC+1:20")).toBeInTheDocument();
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

  it("records a roast from the tab bar on the last coffee, and needs a green weight", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    renderApp("/record");
    expect(await screen.findByRole("heading", { level: 1, name: "Record roast" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Coffee" })).toHaveValue(lot.id);
    await user.click(screen.getByRole("button", { name: "Save R-001" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter the green weight in grams.");
    expect((await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records?drafts=1")).roasts).toEqual([]);
    await user.click(screen.getByRole("radio", { name: "1000 g" }));
    expect(screen.getByLabelText("Green in · g")).toHaveValue("1000");
    expect(screen.getByText(/Stock after this roast: 9.00 kg/)).toBeInTheDocument();
  });

  it("links to Roasts to finish from the roast log, with how many are waiting", async () => {
    const { lot, roaster } = await setUp();
    const first = renderApp("/");
    expect(await screen.findByRole("link", { name: /^0 roasts to finish/ })).toHaveAttribute("href", "/pending");
    first.unmount();
    await call("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate: "2026-12-05", roastedAt: "2026-12-05T10:00:00Z",
    });
    renderApp("/");
    expect(await screen.findByRole("link", { name: /1 roast to finish/ })).toHaveAttribute("href", "/pending");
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
  await user.click(await screen.findByRole("radio", { name: /Blank sheet/ }));
  expect(screen.getByText("No steps yet")).toBeInTheDocument();
  const halfSlot = roaster.sizes.find(s => s.grams === 500)!;
  await user.selectOptions(screen.getByLabelText("Batch size"), halfSlot.slotId!);
  // A slot never changes a batch that is already typed.
  expect(screen.getByLabelText("Green weight · g")).toHaveValue("1000");
  expect(screen.getByText("Planning 1000 g in the 500 g size.")).toBeInTheDocument();
  await user.type(screen.getByLabelText("Charge BT · °C"), "201");
  await user.type(screen.getByLabelText("Drop limit · °C"), "208");
  await user.click(screen.getByText("Goal and notes"));
  await user.selectOptions(screen.getByLabelText("Goal"), "New goal");
  await user.type(screen.getByLabelText("Goal name"), "Mature Brazil");
  const notes = "Check displayed units.\nHold until the next cue.";
  await user.type(screen.getByLabelText("Sheet notes"), notes);

  await user.click(screen.getByRole("button", { name: "Add charge settings" }));
  let dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByLabelText("When")).toHaveValue("CHARGE");
  await user.type(dialog.getByLabelText("Heat %"), "70");
  await user.type(dialog.getByLabelText("Air %"), "40");
  await user.type(dialog.getByLabelText("Drum rpm"), "65");
  await user.click(dialog.getByRole("button", { name: "Add step" }));
  expect(screen.getByText(/Drum cannot use 65/)).toBeInTheDocument();
  const drum = screen.getByRole("textbox", { name: "Drum rpm · Charge" });
  await user.clear(drum);
  await user.type(drum, "60");
  expect(screen.queryByText(/Drum cannot use/)).toBeNull();

  await user.click(screen.getByRole("button", { name: "+ Add step" }));
  dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByLabelText("When")).toHaveValue("BT");
  await user.type(dialog.getByLabelText("Rising BT · °C"), "212");
  await user.click(dialog.getByRole("button", { name: "Add step" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("Keep this below the 208 °C drop limit.");
  await user.clear(dialog.getByLabelText("Rising BT · °C"));
  await user.type(dialog.getByLabelText("Rising BT · °C"), "168");
  await user.click(dialog.getByRole("button", { name: "Add step" }));
  expect(screen.getByRole("listitem", { name: "Step 2 · Rising BT 168 °C" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "+ Drop" }));
  dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByLabelText("Drop by")).toHaveValue("FC_PLUS");
  await user.type(dialog.getByLabelText("Time after FC · m:ss"), "104");
  await user.click(dialog.getByRole("button", { name: "Add step" }));
  expect(screen.getByRole("button", { name: "Edit Drop at FC+1:04" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Save plan" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
  await user.click(await screen.findByRole("link", { name: "Edit plan" }));
  await user.click(await screen.findByRole("button", { name: "View sheet" }));
  const view = within(screen.getByRole("dialog", { name: "Saved run sheet" }));
  expect(view.getByText(/Drop by 208/)).toBeInTheDocument();
  expect(view.getByText(/Check displayed units/).textContent).toBe(notes);
  expect(view.getByRole("radio", { name: "Actions only" })).toBeChecked();
  expect(view.queryByText(/168 °C/)).toBeNull();
  await user.click(view.getByRole("radio", { name: "Full grid" }));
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
  await user.click(await screen.findByRole("radio", { name: /Blank sheet/ }));
  await user.type(screen.getByLabelText("Charge BT · °C"), "201");
  // The M10 starts on its own preset. A custom range is one choice away.
  expect(screen.getByLabelText("Temperature guides")).toHaveValue("m10");
  await user.selectOptions(screen.getByLabelText("Temperature guides"), "custom");
  await user.selectOptions(screen.getByLabelText("Pattern"), "5-058");
  const start = screen.getByLabelText("From · °C");
  await user.clear(start);
  await user.type(start, "165");
  await user.click(screen.getByRole("button", { name: "Show guides" }));
  await user.click(screen.getByRole("button", { name: "Add charge settings" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByLabelText("Heat %"), "70");
  await user.type(dialog.getByLabelText("Air %"), "40");
  await user.type(dialog.getByLabelText("Drum rpm"), "60");
  await user.type(dialog.getByLabelText("Stage"), "Drying");
  await user.click(dialog.getByRole("button", { name: "Add step" }));
  const guide = within(screen.getByRole("listitem", { name: "Guide Rising BT 178 °C" }));
  await user.type(guide.getByRole("textbox", { name: "Heat % · Guide Rising BT 178 °C" }), "55");
  expect(screen.getByRole("textbox", { name: "Heat % · Rising BT 178 °C" })).toHaveValue("55");
  await user.click(screen.getByRole("radio", { name: "Actions only" }));
  expect(screen.queryByRole("listitem", { name: /^Guide/ })).toBeNull();
  expect(screen.getByRole("listitem", { name: "Step 2 · Rising BT 178 °C" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "+ Drop" }));
  const drop = within(screen.getByRole("dialog"));
  await user.type(drop.getByLabelText("Time after FC · m:ss"), "104");
  await user.click(drop.getByRole("button", { name: "Add step" }));
  await user.click(screen.getByRole("button", { name: "Save plan" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
  const link = await screen.findByRole("link", { name: "Edit plan" });
  const saved = await call<Plan>("GET", "/api" + link.getAttribute("href"));
  expect(saved.rows).toHaveLength(3);
  expect(saved.rows[1]!.time).toMatchObject({ kind: "BT", c: 178 });
  // A guide typed into joins the stage of the step above it.
  expect(saved.rows[1]!.stage).toBe("Drying");
  expect(saved.sheet?.checkpoints).toEqual({ pattern: "5-058", startC: 165, endC: 198 });
});

it("keeps a setting that is not a number on screen, and will not save or show the sheet with it", async () => {
  const user = userEvent.setup();
  const { lot } = await setUp();
  const { router } = renderApp(`/plans/new?lotId=${lot.id}`);
  const heat = await screen.findByRole("textbox", { name: "Heat % · 6:30" });
  await user.clear(heat);
  await user.type(heat, "oops");
  expect(heat).toHaveValue("oops");
  expect(heat).toHaveAttribute("aria-invalid", "true");
  await user.click(screen.getByRole("button", { name: "View sheet" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Fix the settings marked in red.");
  expect(screen.queryByRole("dialog", { name: "Saved run sheet" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Save plan" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Fix the settings marked in red.");
  expect(router.state.location.pathname).toBe("/plans/new");

  // A charge or drop limit that is not a temperature stops it too.
  await user.clear(heat);
  await user.type(heat, "60");
  const charge = screen.getByLabelText("Charge BT · °C");
  await user.clear(charge);
  await user.type(charge, "hot");
  await user.type(screen.getByLabelText("Drop limit · °C"), "20x");
  await user.click(screen.getByRole("button", { name: "View sheet" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Check the charge BT, drop limit.");
  expect(charge).toHaveAttribute("aria-invalid", "true");
  expect(screen.queryByRole("dialog", { name: "Saved run sheet" })).toBeNull();
});

it("never hides a guide with a setting that is not a number under Actions only", async () => {
  const user = userEvent.setup();
  const { lot } = await setUp();
  renderApp(`/plans/new?lotId=${lot.id}`);
  await user.click(await screen.findByRole("radio", { name: /Blank sheet/ }));
  await user.click(screen.getByRole("button", { name: "Add charge settings" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByLabelText("Heat %"), "70");
  await user.click(dialog.getByRole("button", { name: "Add step" }));
  await user.type(screen.getByRole("textbox", { name: "Heat % · Guide Rising BT 150 °C" }), "x");
  await user.click(screen.getByRole("radio", { name: "Actions only" }));
  expect(screen.getByRole("listitem", { name: "Guide Rising BT 150 °C" })).toBeInTheDocument();
  expect(screen.queryByRole("listitem", { name: "Guide Rising BT 155 °C" })).toBeNull();
  expect(screen.getByRole("textbox", { name: "Heat % · Guide Rising BT 150 °C" })).toHaveValue("x");
  expect(screen.getByText(/Showing only the steps where you change a setting/)).toBeInTheDocument();
});

it("shows a saved plan nobody changed as saved, even when it differs from its start", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  // An older plan, written on a blank sheet and saved without the roaster's controls.
  const plan = await call<Plan>("POST", "/api/plans", {
    lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: "2026-12-12", sourceKind: "BLANK",
    sourceRoastId: null, sourceRows: [], chargeC: 214, rows: sheet(roaster),
  });
  renderApp(`/plans/${plan.id}`);
  expect(await screen.findByText("Your own steps · 5")).toBeInTheDocument();
  const open = async () => {
    await user.click(screen.getByRole("button", { name: "View sheet" }));
    return within(screen.getByRole("dialog", { name: "Saved run sheet" }));
  };
  let view = await open();
  expect(view.getByText(/Version \d+/)).toBeInTheDocument();
  expect(view.getByText(/Plan was made before the roaster's controls were saved/)).toBeInTheDocument();
  expect(view.queryByText(/Ready to roast/)).toBeNull();
  await user.click(view.getByRole("button", { name: "Back to plan" }));

  const charge = screen.getByLabelText("Charge BT · °C");
  await user.clear(charge);
  await user.type(charge, "215");
  view = await open();
  expect(view.getByText(/Not saved yet/)).toBeInTheDocument();
  await user.click(view.getByRole("button", { name: "Back to plan" }));
  // Back to what was loaded is saved again.
  await user.clear(charge);
  await user.type(charge, "214");
  view = await open();
  expect(view.getByText(/Version \d+/)).toBeInTheDocument();
});

it("keeps the roaster when switching lot", async () => {
  const user = userEvent.setup();
  const { roaster, lot } = await setUp();
  const other = await call<Lot>("POST", "/api/green-lots", {
    name: "Guji Natural", origin: "Ethiopia", region: null, variety: null, altitudeMinM: null, altitudeMaxM: null, supplier: null,
    cropYear: null, receivedDate: null, process: "Natural", receivedGrams: null, densityGramsPerLitre: null, moisturePct: null,
  });
  const { router } = renderApp(`/plans/new?lotId=${lot.id}`);
  await user.selectOptions(await screen.findByRole("combobox", { name: "Lot" }), other.id);
  await waitFor(() => expect(router.state.location.search).toMatchObject({ lotId: other.id, roasterId: roaster.id }));
});

it("says what moving to another roaster's sheet changes before it moves the plan", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const bench = await call<Roaster>("POST", "/api/roasters", { name: "Bench drum" });
  const gas = (await call<Roaster>("PUT", `/api/roasters/${bench.id}/controls`, {
    controls: [{ id: null, name: "Gas", unit: "%", min: 0, max: 100, step: 5 }],
  })).controls[0]!;
  await call("PUT", `/api/roasters/${bench.id}/sizes/500`, {
    chargeC: 200, rows: [{ id: "c", time: { kind: "CHARGE" }, stage: "", watchFor: "", settings: { [gas.id]: 50 } }],
  });
  renderApp(`/plans/new?lotId=${lot.id}&roasterId=${roaster.id}`);
  expect(await screen.findByRole("heading", { level: 1, name: "Plan · 1000 g" })).toBeInTheDocument();
  const slot = roaster.sizes.find((s) => s.grams === 1000)!.slotId!;
  await user.selectOptions(screen.getByLabelText("Batch size"), slot);
  expect(screen.getByLabelText("Temperature guides")).toHaveValue("m10");
  await user.click(screen.getByText(/Other coffees and sizes/));
  const benchDefault = () => screen.getByRole("radio", { name: /Roaster default for this size · 500 g.*Bench drum/ });

  await user.click(benchDefault());
  const ask = screen.getByRole("alertdialog", { name: "Move this plan to Bench drum?" });
  expect(ask).toHaveTextContent("The green batch changes from 1000 g to 500 g.");
  expect(ask).toHaveTextContent("The 1000 g batch size is cleared.");
  expect(ask).toHaveTextContent("Its temperature guides are removed");
  await user.click(within(ask).getByRole("button", { name: "Keep my edits" }));
  expect(screen.getByRole("heading", { level: 1, name: "Plan · 1000 g" })).toBeInTheDocument();
  expect(screen.getByLabelText("Batch size")).toHaveValue(slot);

  await user.click(benchDefault());
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Move plan" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Plan · 500 g" })).toBeInTheDocument();
  expect(screen.getByLabelText("Batch size")).toHaveValue("");
  expect(screen.getByLabelText("Temperature guides")).toHaveValue("none");
});


it("records optional crossings and session context without attesting execution", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const roast = await call<RoastRecord>("POST", "/api/roast-records", {
    planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 500,
    roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
  });
  const { router } = renderApp(`/roasts/${roast.id}/record`);
  await user.click(await screen.findByText("Time at each BT · optional"));
  await user.type(screen.getByLabelText("Time at 165 °C"), "4:30");
  expect(screen.getByLabelText("How sure of time at 165 °C")).toHaveValue("ESTIMATED");
  await user.selectOptions(screen.getByLabelText("How sure of time at 165 °C"), "CONFIRMED");
  expect(screen.getByText("165 °C at 4:30 · Exact · Edit")).toBeInTheDocument();
  await user.type(screen.getByLabelText("Time at 165 °C"), "{Backspace}0");
  expect(screen.getByLabelText("How sure of time at 165 °C")).toHaveValue("ESTIMATED");
  await user.selectOptions(screen.getByLabelText("How sure of time at 165 °C"), "CONFIRMED");
  await user.type(screen.getByLabelText("Time at 175 °C"), "520");
  await user.click(screen.getByText("Session · optional"));
  await user.type(screen.getByLabelText("Session name"), "test morning");
  await user.type(screen.getByLabelText("Batch no. in session"), "3");
  await user.type(screen.getByLabelText("Time from last drop to this charge · m:ss"), "8:00");
  await user.click(screen.getByRole("checkbox", { name: "No roasted weight taken" }));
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

it("marks a number as a rough guess with the tick beside it, and counts typed numbers as exact", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const draft = await call<RoastRecord>("POST", "/api/roast-records", {
    planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 500,
    roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
  });
  const { router } = renderApp(`/roasts/${draft.id}/record`);
  await user.type(await screen.findByLabelText("First crack BT · °C"), "195");
  await user.type(screen.getByLabelText("Drop BT · °C"), "207");
  expect(screen.queryByText(/Check numbers against photo/)).toBeNull();
  expect(screen.queryByText(/Where the numbers came from/)).toBeNull();
  await user.click(screen.getByRole("checkbox", { name: "First crack BT is a rough guess" }));
  await user.click(screen.getByRole("checkbox", { name: "No roasted weight taken" }));
  await user.click(screen.getByRole("button", { name: "Save roast" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${draft.id}`));
  const saved = await call<RoastRecord>("GET", "/api/roast-records/" + draft.id);
  expect(saved.evidence?.states).toMatchObject({ firstCrackTempC: "ESTIMATED", dropTempC: "CONFIRMED" });
});

it("lets older unchecked numbers be marked exact in one go, and keeps their photo links", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const draft = await call<RoastRecord>("POST", "/api/roast-records", {
    planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 500,
    roastDate: "2026-11-14", roastedAt: "2026-11-14T10:14:00Z",
  });
  // An older roast: numbers saved before they were marked, one of them linked to a photo.
  await call("PUT", `/api/roast-records/${draft.id}`, {
    roastedGrams: null, weightNotTaken: true, dropTempC: 214, dryEndSeconds: 272, firstCrackSeconds: null, dropSeconds: null,
    chargeGrams: 500, chargeC: 203, colour: { bean: null, ground: null }, sourceKind: "BLANK", sourceRows: [], rows: [], notes: "",
    review: { mode: "UNKNOWN", states: { chargeGrams: "CONFIRMED" }, observations: [], sourceRefs: { dropTempC: "photo:old" } },
    finish: true,
  });
  const before = await call<RoastRecord>("GET", "/api/roast-records/" + draft.id);
  expect(before.evidence?.states.dropTempC ?? "UNKNOWN").toBe("UNKNOWN");
  const { router } = renderApp(`/roasts/${draft.id}/record`);
  expect(await screen.findByText("3 numbers aren't checked, so comparisons leave them out.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Mark them exact" }));
  expect(screen.queryByText(/aren't checked/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Save roast" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${draft.id}`));
  const saved = await call<RoastRecord>("GET", "/api/roast-records/" + draft.id);
  expect(saved.evidence).toMatchObject({
    states: { chargeGrams: "CONFIRMED", chargeC: "CONFIRMED", dryEndSeconds: "CONFIRMED", dropTempC: "CONFIRMED" },
    sourceRefs: { dropTempC: "photo:old" },
  });
});

it("blocks unfinished times on both saves and stores Extra readings and long session gaps in seconds", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const roast = await api.createRoastRecord({
    planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 500,
    roastDate: "2026-12-12", roastedAt: "2026-12-12T10:14:00Z",
  });
  const { router } = renderApp(`/roasts/${roast.id}/record`);
  await user.click(await screen.findByRole("button", { name: "Add reading" }));
  await user.click(screen.getByRole("button", { name: "Save roast" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Reading 1 is empty. Add a setting, BT or time, or remove the reading.");
  const time = screen.getByLabelText("Time from charge · m:ss");
  await user.type(time, "405");
  expect(time).toHaveValue("4:05");
  await user.type(time, "{Backspace}{Backspace}61");
  for (const name of ["Save roast", "Save & finish later"]) {
    await user.click(screen.getByRole("button", { name }));
    expect(time).toHaveFocus();
    expect(time).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Use m:ss");
  }
  await user.clear(time);
  await user.type(time, "4:05");
  await user.click(screen.getByText("Session · optional"));
  await user.type(screen.getByLabelText("Time from last drop to this charge · m:ss"), "120:09");
  await user.click(screen.getByRole("checkbox", { name: "No roasted weight taken" }));
  await user.click(screen.getByRole("button", { name: "Save roast" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${roast.id}`));
  expect((await api.roastRecord(roast.id)).evidence).toMatchObject({
    observations: [{ seconds: 245, state: "CONFIRMED" }], session: { gapSeconds: 7209 },
  });
  expect(await screen.findByText("Session · 120:09 since last drop")).toBeInTheDocument();
});

it("suggests the previous batch on this roaster and saves an edited session without copying its gap or warm-up", async () => {
  const user = userEvent.setup();
  const { lot, roaster } = await setUp();
  const draft = (roastedAt: string, roasterId = roaster.id) => api.createRoastRecord({
    lotId: lot.id, planId: null, roasterId, chargeGrams: 500, roastDate: "2026-12-12", roastedAt,
  });
  const first = await draft("2026-12-12T09:00:00+08:00");
  await api.saveRoastRecord(first.id, {
    roastedGrams: 430, chargeGrams: 500, chargeC: null, dropTempC: 207.5,
    dryEndSeconds: null, firstCrackSeconds: null, dropSeconds: null, revision: first.revision,
    colour: { bean: null, ground: null }, sourceKind: "BLANK", sourceRows: [], rows: [], notes: "", finish: true,
    review: { mode: "UNKNOWN", states: { dropTempC: "CONFIRMED" }, observations: [],
      session: { id: "12 Dec morning", position: 3, gapSeconds: 70, soak: "10 min" } },
  });
  await draft("2026-12-12T09:15:00+08:00", (await api.createRoaster("Bullet R2")).id);
  await draft("2026-12-12T10:00:00+08:00");
  const second = await draft("2026-12-12T01:30:00Z");
  const { router } = renderApp(`/roasts/${second.id}/record`);
  await user.click(await screen.findByText("Session · optional"));
  expect(screen.getByText("· Filled in from " + first.number)).toBeInTheDocument();
  const name = screen.getByLabelText("Session name");
  expect(name).toHaveValue("12 Dec morning");
  expect(screen.getByLabelText("Batch no. in session")).toHaveValue(4);
  expect(screen.getByLabelText("Roast before this one")).toHaveValue(first.number);
  expect(screen.getByLabelText("Last batch's drop BT · °C")).toHaveValue(207.5);
  expect(screen.getByLabelText("Time from last drop to this charge · m:ss")).toHaveValue("");
  expect(screen.getByLabelText("Warm-up before this batch")).toHaveValue("");
  await user.clear(name);
  await user.type(name, "New session");
  await user.click(screen.getByRole("button", { name: "Save & finish later" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
  expect((await api.roastRecord(second.id)).evidence?.session).toEqual({
    id: "New session", position: 4, previous: first.number, previousDropC: 207.5,
  });
});

it("moves a step by typing its BT, adds one halfway with +, and refuses a BT already taken", async () => {
  const user = userEvent.setup();
  const { lot } = await setUp();
  renderApp(`/plans/new?lotId=${lot.id}`);
  await user.click(await screen.findByRole("radio", { name: /Blank sheet/ }));
  await user.type(screen.getByLabelText("Charge BT · °C"), "201");
  await user.selectOptions(screen.getByLabelText("Temperature guides"), "none");
  await user.click(screen.getByRole("button", { name: "Add charge settings" }));
  let dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByLabelText("Heat %"), "70");
  await user.type(dialog.getByLabelText("Air %"), "40");
  await user.type(dialog.getByLabelText("Drum rpm"), "60");
  await user.click(dialog.getByRole("button", { name: "Add step" }));
  for (const c of ["150", "168"]) {
    await user.click(screen.getByRole("button", { name: "+ Add step" }));
    dialog = within(screen.getByRole("dialog"));
    await user.type(dialog.getByLabelText("Rising BT · °C"), c);
    await user.click(dialog.getByRole("button", { name: "Add step" }));
  }
  // A plan on BT draws along BT, with its guides beside the run sheet.
  expect(screen.getByRole("heading", { name: "Machine settings by BT" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Planned settings" })).toBeNull();

  const bt = screen.getByRole("textbox", { name: "BT for Rising BT 150 °C" });
  await user.clear(bt);
  await user.type(bt, "175{Enter}");
  const names = () => screen.getAllByRole("listitem").map((li) => li.getAttribute("aria-label")).filter((n) => n?.startsWith("Step"));
  expect(names()).toEqual(["Step 1 · Charge", "Step 2 · Rising BT 168 °C", "Step 3 · Rising BT 175 °C"]);

  await user.click(screen.getByRole("button", { name: "Add a step at 172 °C" }));
  expect(names()).toEqual(["Step 1 · Charge", "Step 2 · Rising BT 168 °C", "Step 3 · Rising BT 172 °C", "Step 4 · Rising BT 175 °C"]);

  const taken = screen.getByRole("textbox", { name: "BT for Rising BT 172 °C" });
  await user.clear(taken);
  await user.type(taken, "168{Enter}");
  expect(screen.getByText("There is already a step at 168 °C.")).toBeInTheDocument();
  expect(taken).toHaveValue("172");

  await user.click(screen.getByRole("button", { name: "Remove Rising BT 172 °C" }));
  expect(names()).toEqual(["Step 1 · Charge", "Step 2 · Rising BT 168 °C", "Step 3 · Rising BT 175 °C"]);
  // The step dialog no longer asks what to watch for.
  await user.click(screen.getByRole("button", { name: "Edit Rising BT 168 °C" }));
  expect(within(screen.getByRole("dialog")).queryByLabelText("Watch for")).toBeNull();
});

it("divides a BT sheet at the expected dry end and first crack, and saves them with the steps' phases", async () => {
  const user = userEvent.setup();
  const { lot } = await setUp();
  const { router } = renderApp(`/plans/new?lotId=${lot.id}`);
  await user.click(await screen.findByRole("radio", { name: /Blank sheet/ }));
  await user.type(screen.getByLabelText("Charge BT · °C"), "201");
  await user.selectOptions(screen.getByLabelText("Temperature guides"), "none");
  await user.click(screen.getByRole("button", { name: "Add charge settings" }));
  let dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByLabelText("Heat %"), "70");
  await user.type(dialog.getByLabelText("Air %"), "40");
  await user.type(dialog.getByLabelText("Drum rpm"), "60");
  await user.click(dialog.getByRole("button", { name: "Add step" }));
  for (const [c, stage] of [["150", "Drying"], ["160", "Drying"], ["170", "Maillard"], ["205", ""]] as const) {
    await user.click(screen.getByRole("button", { name: "+ Add step" }));
    dialog = within(screen.getByRole("dialog"));
    await user.type(dialog.getByLabelText("Rising BT · °C"), c);
    if (stage) await user.type(dialog.getByLabelText("Stage"), stage);
    await user.click(dialog.getByRole("button", { name: "Add step" }));
  }
  const names = () => within(screen.getByRole("list", { name: "Run sheet" })).getAllByRole("listitem")
    .map((li) => li.getAttribute("aria-label")).filter((n) => n && !n.startsWith("Guide"));
  // Nothing is expected yet: dry end sits where the Maillard stage starts.
  expect(names()).toEqual(["Step 1 · Charge", "Step 2 · Rising BT 150 °C", "Step 3 · Rising BT 160 °C",
    "Maillard starts at dry end", "Step 4 · Rising BT 170 °C", "Step 5 · Rising BT 205 °C", "Development starts at first crack"]);
  expect(screen.getAllByText("Type the BT where you expect it")).toHaveLength(2);

  const dry = screen.getByRole("textbox", { name: "Expected dry end BT, °C" });
  await user.type(dry, "158{Enter}");
  const crack = screen.getByRole("textbox", { name: "Expected first crack BT, °C" });
  await user.type(crack, "201{Enter}");
  expect(names()).toEqual(["Step 1 · Charge", "Step 2 · Rising BT 150 °C", "Maillard starts at dry end", "Step 3 · Rising BT 160 °C",
    "Step 4 · Rising BT 170 °C", "Development starts at first crack", "Step 5 · Rising BT 205 °C"]);
  // First crack cannot come before dry end.
  await user.clear(crack);
  await user.type(crack, "150{Enter}");
  expect(screen.getByText("First crack comes after dry end, at 158 °C.")).toBeInTheDocument();
  expect(crack).toHaveValue("201");

  await user.click(screen.getByRole("button", { name: "Save plan" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
  const link = await screen.findByRole("link", { name: "Edit plan" });
  const saved = await call<Plan>("GET", "/api" + link.getAttribute("href"));
  expect(saved.milestones).toEqual({ dryEndC: 158, firstCrackC: 201 });
  // The 160 step was typed as Drying; it now sits in Maillard, and is saved so.
  expect(saved.rows.map((r) => r.stage)).toEqual(["", "Drying", "Maillard", "Maillard", ""]);

  await user.click(link);
  expect(await screen.findByRole("textbox", { name: "Expected dry end BT, °C" })).toHaveValue("158");
});
