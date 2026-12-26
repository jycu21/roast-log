import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { TrialComparison } from "../features/roast/components/trial-comparison";
import { renderApp } from "./render";
import { withRealApi } from "./real-api";
import type { Lot, Plan, RoastRecord, Roaster, RunSheetRow } from "../shared/api/contracts";

const { app } = withRealApi();

const call = async <T,>(method: string, path: string, body?: unknown): Promise<T> =>
  (await app().handle(new Request(`http://local${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  }))).json() as Promise<T>;

const sheet = (roaster: Roaster, maillardHeat = 65): (RunSheetRow & { why: string })[] => {
  const [heat, air] = roaster.controls;
  const row = (id: string, seconds: number, stage: string, h: number | null, a: number | null, why = "") =>
    ({ id, time: { kind: "CLOCK" as const, seconds }, stage, watchFor: "", settings: { [heat!.id]: h, [air!.id]: a }, why });
  return [
    row("charge", 0, "Charge", 70, 20),
    row("dry", 285, "Dry end", null, 30),
    row("maillard", 390, "Maillard", maillardHeat, null, maillardHeat === 65 ? "" : "Smelled bread early"),
    row("fc", 516, "First crack", 50, 50),
  ];
};

const cupping = (overall = 6) => ({
  cuppedOn: "2026-12-10", cups: 1, nonUniform: 0, defective: 0,
  attributes: { fragrance: 7, aroma: 7, flavour: 7, aftertaste: 7, acidity: 6, sweetness: 6, mouthfeel: 6, overall },
  aroma: [{ word: "jasmine", family: "Floral", group: "Floral" }], flavour: [], acidity: 9, acidityWords: "", sweetness: 10,
  sweetnessWords: "", mainTastes: ["SWEET"], mouthfeel: [], verdict: "LIGHT", overallImpression: "Clean and sweet.", nextRoast: "Drop 10 s later.",
});

const setUp = async () => {
  const lot = await call<Lot>("POST", "/api/green-lots", {
    name: "Rwanda Inzovu Peaberry", origin: "Rwanda", region: null, variety: "Red Bourbon",
    altitudeMinM: null, altitudeMaxM: null, supplier: null, cropYear: null, receivedDate: null,
    process: "Washed", receivedGrams: 10000, densityGramsPerLitre: null, moisturePct: null,
  });
  const roaster = (await call<Roaster[]>("GET", "/api/roasters")).find((r) => r.name === "Kaleido M10")!;
  const record = async (roastDate: string, maillardHeat: number, notes: string) => {
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000, roastDate, roastedAt: `${roastDate}T10:00:00Z`,
    });
    return call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
      roastedGrams: 862, dropTempC: 201, dryEndSeconds: 290, firstCrackSeconds: 520, dropSeconds: 590, chargeGrams: 1000, chargeC: 214,
      colour: { bean: 68, ground: 74 }, sourceKind: "DEFAULT", sourceRows: sheet(roaster).map(({ why: _, ...row }) => row),
      rows: sheet(roaster, maillardHeat), notes, finish: true,
      review: { mode: "PARTIAL", completeManualSheet: true, states: {}, observations: [] },
    });
  };
  const first = await record("2026-12-05", 60, "Air up at first crack.");
  const second = await record("2026-12-08", 65, "Followed the plan.");
  return { lot, roaster, first, second };
};

const btRoast = async () => {
  const { lot, roaster } = await setUp();
  const [heat, air, drum] = roaster.controls;
  const step = (id: string, time: RunSheetRow["time"], stage: string, h: number | null, a: number | null) =>
    ({ id, time, stage, watchFor: "", settings: { [heat!.id]: h, [air!.id]: a, [drum!.id]: id === "c" ? 60 : null } });
  const bt = (c: number) => ({ kind: "BT" as const, probe: roaster.btProbe ?? "BT", c });
  const rows = [step("c", { kind: "CHARGE" }, "Charge", 85, 15), step("a", bt(128), "Drying", 75, 25),
    step("b", bt(170), "Maillard", 60, 50), step("d", bt(198), "Maillard", 45, 80)];
  const draft = await call<RoastRecord>("POST", "/api/roast-records", {
    planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: 500, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:00:00Z",
  });
  const saved = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
    roastedGrams: 438, chargeGrams: 500, chargeC: 196, turningPointSeconds: 59, turningPointTempC: 108,
    dryEndSeconds: 237, dryEndTempC: 169, firstCrackSeconds: 384, firstCrackTempC: 199, dropSeconds: 395, dropTempC: 201,
    colour: { bean: null, ground: null }, sourceKind: "BLANK", sourceRows: [],
    rows: rows.map((r) => ({ ...r, why: "" })), notes: "", finish: true,
    review: { mode: "PARTIAL", completeManualSheet: true, states: {}, observations: [] },
  });
  expect(saved.id).toBe(draft.id);
  return draft;
};

describe("the roast page", () => {
  it("shows the results, the deviations with their reasons, and related roasts", async () => {
    const user = userEvent.setup();
    const { first } = await setUp();
    renderApp(`/roasts/${first.id}`);

    expect(await screen.findByRole("heading", { level: 1, name: "R-001" })).toBeInTheDocument();
    expect(screen.getByText("Rwanda Inzovu Peaberry · Kaleido M10 · 1000 g · 05 Dec 2026")).toBeInTheDocument();
    expect(screen.getByText("NOT CUPPED YET")).toBeInTheDocument();
    expect(screen.getByText("1000 → 862 g")).toBeInTheDocument();
    expect(screen.getByText("68 / 74")).toBeInTheDocument();
    expect(screen.getByText("Heat: 65 → 60")).toBeInTheDocument();
    expect(screen.getByText("Why: Smelled bread early")).toBeInTheDocument();
    const related = within(screen.getByRole("region", { name: "Related roasts" }));
    expect(related.getByText("Rwanda Inzovu Peaberry · 1000 g · Kaleido M10 · 2 roasts, oldest first")).toBeInTheDocument();
    expect(related.getByRole("row", { name: "Green weight 1000 g 1000 g" })).toBeInTheDocument();
    expect(related.getByRole("row", { name: /Weight loss 13\.80% 13\.80%/ })).toBeInTheDocument();
    expect(related.getByRole("rowheader", { name: "Rest days" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^This lot$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to next roast" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit roast" })).toHaveAttribute("href", expect.stringMatching(/\/roasts\/[^/]+\/record$/));
    expect(screen.getByRole("heading", { level: 2, name: "Steps you used" })).toBeInTheDocument();
    expect(screen.getByText("Roast notes")).toBeInTheDocument();
    expect(screen.getByText("Air up at first crack.")).toBeInTheDocument();
    // A short development phase still has room for its label.
    expect(screen.getByText("Dev 1:10")).toHaveStyle({ minWidth: "max-content" });

    const next = screen.getByRole("textbox", { name: "Next roast notes / changes" });
    await user.type(next, "Drop 10 s later.");
    await user.tab();
    await waitFor(async () => expect((await call<RoastRecord>("GET", `/api/roast-records/${first.id}`)).nextRoast).toBe("Drop 10 s later."));

    await user.click(screen.getAllByRole("button", { name: "Save as profile" })[0]!);
    const name = screen.getByRole("textbox", { name: "Profile name" });
    expect(name).toHaveAccessibleDescription(/^For .+ at 1000 g$/);
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Name the profile.");
    await user.type(name, "V4.3");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    expect((await screen.findAllByRole("button", { name: "Saved as V4.3" }))[0]).toBeDisabled();
    expect((await call<RoastRecord>("GET", `/api/roast-records/${first.id}`)).profileName).toBe("V4.3");
  });

  it("draws the settings along rising BT when the steps start at a BT", async () => {
    const draft = await btRoast();
    renderApp(`/roasts/${draft.id}`);

    expect(await screen.findByRole("heading", { level: 2, name: "Machine settings by BT" })).toBeInTheDocument();
    const graph = screen.getByRole("img", { name: /settings along rising BT/ });
    expect(within(graph).getByText("TP 0:59")).toBeInTheDocument();
    expect(within(graph).getByText("FC 6:24")).toBeInTheDocument();
    expect(within(graph).getByText("DROP 6:35")).toBeInTheDocument();
    expect(screen.getByText("Along BT, not time. Development 0:11 · BT rose 2 °C from first crack to drop.")).toBeInTheDocument();
    expect(screen.queryByText(/No graph for this roast/)).not.toBeInTheDocument();
  });

  it("names the profile a roast was recorded from in the roast log", async () => {
    const source = await btRoast();
    await call("PUT", `/api/roast-records/${source.id}/profile`, { name: "V4.3" });
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: source.lotId, roasterId: source.roasterId, chargeGrams: 500, roastDate: "2026-12-13", roastedAt: "2026-12-13T10:00:00Z",
      profile: { roastId: source.id }, followed: "TABLE",
    });
    const plan = await call<RoastRecord>("GET", `/api/roast-records/${draft.id}`);
    const done = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
      roastedGrams: 437, chargeGrams: 500, chargeC: 196, dryEndSeconds: 230, firstCrackSeconds: 380, dropSeconds: 392, dropTempC: 201,
      colour: { bean: null, ground: null }, sourceKind: "PLAN", sourceRows: plan.sourceRows, rows: [], notes: "", finish: true,
      revision: plan.revision, review: { mode: "FOLLOWED", states: {}, observations: [] },
    });
    expect(done).toMatchObject({ draft: false, planName: "V4.3" });
    renderApp("/");
    const row = (await screen.findAllByText(plan.number)).map((el) => el.closest("tr")).find(Boolean)!;
    expect(within(row).getByText("V4.3")).toBeInTheDocument();
  });

  it("names the profile on the roast page", async () => {
    const user = userEvent.setup();
    const draft = await btRoast();
    renderApp(`/roasts/${draft.id}`);
    await user.click(await screen.findByRole("button", { name: "Name the profile" }));
    await user.type(screen.getByRole("textbox", { name: "Profile this roast ran" }), "UL-Fast");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText("UL-Fast")).toBeInTheDocument();
    expect((await call<RoastRecord>("GET", `/api/roast-records/${draft.id}`)).planName).toBe("UL-Fast");
    await user.click(screen.getByRole("button", { name: "Rename the profile" }));
    expect(screen.getByRole("textbox", { name: "Profile this roast ran" })).toHaveValue("UL-Fast");
  });

  it("sets the roast against its plan's targets, and next to the roast before it", async () => {
    const { lot, roaster } = await setUp();
    const rows = sheet(roaster).map(({ why: _, ...row }) => row);
    const plan = await call<Plan>("POST", "/api/plans", {
      lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: "2026-12-10", sourceKind: "BLANK", sourceRoastId: null,
      sourceRows: [], chargeC: 213, rows,
      targets: { drying: { low: 280, high: 290 }, maillard: { low: 240, high: 250 }, development: { low: 60, high: 75 } },
    });
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: plan.id, planRevision: plan.revision, lotId: lot.id, roasterId: roaster.id, chargeGrams: 1000,
      roastDate: "2026-12-10", roastedAt: "2026-12-10T10:00:00Z",
    });
    await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
      roastedGrams: 860, dropTempC: 202, dryEndSeconds: 286, firstCrackSeconds: 522, dropSeconds: 600, chargeGrams: 1000, chargeC: 213,
      colour: { bean: null, ground: null }, sourceKind: "PLAN", sourceRows: plan.rows, rows: sheet(roaster), notes: "", finish: true,
      review: { mode: "FOLLOWED", states: {}, observations: [] },
    });
    renderApp(`/roasts/${draft.id}`);
    const table = await screen.findByRole("table", { name: "Target vs actual" });
    const row = (name: string) => within(table).getByRole("rowheader", { name }).closest("tr")!;
    expect(row("Drying")).toHaveTextContent("4:40–4:504:46Inside");
    expect(row("Maillard")).toHaveTextContent("4:00–4:103:564 s short");
    expect(row("First crack")).toHaveTextContent("No target8:42");
    expect(row("Development")).toHaveTextContent("1:00–1:151:183 s over");

    const milestones = screen.getByRole("table", { name: "Milestones of related roasts" });
    expect(within(milestones).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Milestone", "R-00105 Dec 2026", "R-00208 Dec 2026", "R-003This roast"]);
    const milestone = (name: string) => within(milestones).getByRole("rowheader", { name }).closest("tr")!;
    expect(milestone("Charge BT")).toHaveTextContent(/^Charge BT214 °C214 °C213 °C−1$/);
    expect(milestone("Dry end")).toHaveTextContent(/^Dry end4:504:504:46−4 s$/);
    expect(milestone("Drop")).toHaveTextContent(/^Drop9:509:5010:00\+10 s$/);
    expect(milestone("Development")).toHaveTextContent(/1:18 · 13\.0%\+8 s$/);
    expect(milestone("Drop BT")).toHaveTextContent(/^Drop BT201 °C201 °C202 °C\+1$/);
    const settings = screen.getByRole("table", { name: "Settings of related roasts" });
    expect(within(settings).getAllByRole("cell").filter((c) => c.textContent?.endsWith("(changed)"))).toHaveLength(1);
  });

  it("leaves out Target vs actual when the roast's plan had no targets", async () => {
    const { first } = await setUp();
    renderApp(`/roasts/${first.id}`);
    expect(await screen.findByRole("heading", { level: 1, name: "R-001" })).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Target vs actual" })).toBeNull();
    const settings = screen.getByRole("table", { name: "Settings of related roasts" });
    const changed = within(settings).getAllByRole("cell").filter((c) => c.textContent?.endsWith("(changed)"));
    expect(changed).toHaveLength(1);
    expect(changed[0]!.closest("tr")).toHaveTextContent(/^6:30/);
  });

  it("sends roasts missing Exact numbers to a page that lists them, and filters the log by them", async () => {
    const user = userEvent.setup();
    const draft = await btRoast();
    const roast = await call<RoastRecord>("GET", `/api/roast-records/${draft.id}`);
    renderApp("/");
    const card = await screen.findByRole("link", { name: /^\d+ roasts? missing exact numbers/ });
    expect(card).toHaveAttribute("href", "/comparison-data");
    await user.selectOptions(screen.getByRole("combobox", { name: "Exact numbers" }), "Complete");
    expect(screen.queryAllByText(roast.number).filter((el) => el.closest("tbody"))).toHaveLength(0);
    await user.selectOptions(screen.getByRole("combobox", { name: "Exact numbers" }), "Missing some");
    expect(screen.getAllByText(roast.number).filter((el) => el.closest("tbody")).length).toBeGreaterThan(0);

    await user.click(card);
    expect(await screen.findByRole("heading", { level: 1, name: "Comparison data" })).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Comparison data" });
    const weight = within(table).getByRole("rowheader", { name: /^Weight loss/ }).closest("tr")!;
    expect(within(weight).getByRole("link", { name: roast.number })).toHaveAttribute("href", `/roasts/${roast.id}/record`);
    expect(within(table).getByRole("rowheader", { name: /^Cupping scores/ }).closest("tr")).toHaveTextContent(/All \d+ · go to Cupping/);
  });

  it("lays the steps out across, one row a setting, with kept values in grey", async () => {
    const draft = await btRoast();
    renderApp(`/roasts/${draft.id}`);

    const table = await screen.findByRole("table", { name: "Steps you used" });
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent))
      .toEqual(["Setting", "Charge", "↑ 128 °C", "↑ 170 °C", "↑ 198 °C"]);
    const drum = within(table).getByRole("rowheader", { name: "Drum rpm" }).closest("tr")!;
    expect(within(drum).getAllByRole("cell").map((td) => td.textContent)).toEqual(["60", "hold 60", "hold 60", "hold 60"]);
    expect(screen.queryByRole("list", { name: "Run sheet" })).not.toBeInTheDocument();
  });

  it("groups the steps by stage, one line a step, on a phone", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)", media: query, addEventListener: () => {}, removeEventListener: () => {},
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const draft = await btRoast();
    renderApp(`/roasts/${draft.id}`);

    const maillard = await screen.findByRole("table", { name: "Maillard steps" });
    expect(within(maillard).getAllByRole("rowheader").map((th) => th.textContent)).toEqual(["↑ 170 °C", "↑ 198 °C"]);
    expect(screen.getByRole("table", { name: "Drying steps" })).toBeInTheDocument();
  });

  it("keeps a matching test roast in the averages and explains a different goal in its own column", async () => {
    const { roaster, second } = await setUp();
    const run = (id: string, dropSeconds: number): RoastRecord => ({
      ...second, id, number: id, planId: "plan-" + id, dropSeconds,
      sheet: { version: 2, slotId: "size", objective: null, notes: "", experimental: false, maxDropC: null, configRevision: 1,
        machine: { name: roaster.name, controls: roaster.controls, btProbe: "BT", verified: true } },
      evidence: { ...second.evidence!, mode: "FOLLOWED", planRevision: 1, plannedChargeC: 214, states: { dropSeconds: "CONFIRMED" } },
    });
    const current = run("R-001", 590), test = run("R-002", 591), other = run("R-003", 610);
    test.sheet!.experimental = true;
    other.sheet!.objective = { key: "espresso", label: "Espresso" };
    render(<TrialComparison roast={current} others={[test, other]} />);
    expect(screen.getByText("Left out · Different goal: R-003")).toBeInTheDocument();
    expect(screen.getByText("How consistent · 2 matching roasts")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Drop · m:ss 2 9:50.5 9:50–9:51 0:01 0:00.71" })).toBeInTheDocument();
  });

  it("explains why the selected batches have no consistency table", async () => {
    const user = userEvent.setup();
    const { first } = await setUp();
    renderApp(`/roasts/${first.id}`);
    const related = within(await screen.findByRole("region", { name: "Related roasts" }));
    const other = related.getByRole("checkbox", { name: "Compare R-002" });
    await user.click(other);
    const left = await related.findByText("Left out · No linked plan: R-001, R-002");
    expect(screen.getByText("How consistent · needs 2 matching roasts")).toBeInTheDocument();
    expect(screen.queryByText(/^How consistent · \d+ matching roasts$/)).toBeNull();
    await user.click(other);
    expect(left).not.toBeInTheDocument();
  });

  it("hides the comparison until another roast is ticked", async () => {
    const { first } = await setUp();
    const { rerender } = render(<TrialComparison roast={first} others={[]} />);
    expect(screen.queryByRole("heading", { name: "Roast comparison" })).toBeNull();
    expect(screen.queryByText(/^Session ·/)).toBeNull();
    rerender(<TrialComparison roast={{ ...first, evidence: { ...first.evidence!, session: { id: "14 Dec morning", position: 2, previous: "R-001", gapSeconds: 300 } } }} others={[]} />);
    expect(screen.getByText("Session · 14 Dec morning · batch 2 · 5:00 since last drop")).toBeInTheDocument();
    expect(screen.queryByText(/^Grey values/)).toBeNull();
  });

  it("groups the comparison, greys values that aren't confirmed, and folds rows with nothing in them", async () => {
    const { first, second } = await setUp();
    render(<TrialComparison roast={first} others={[second]} />);
    expect(screen.getByText("Grey values are rough or not checked, so How consistent leaves them out. A dash means nothing was recorded.")).toBeInTheDocument();
    const groups = screen.getAllByRole("table").slice(0, 4).map(table => within(table).getAllByRole("columnheader")[0]!.textContent);
    expect(groups).toEqual(["How it was roasted", "Timeline · m:ss", "Temperatures · °C", "Result"]);
    const fc = screen.getByRole("row", { name: "First crack 8:40 8:40" });
    for (const cell of within(fc).getAllByRole("cell")) expect(cell.querySelector(".unconfirmed")).not.toBeNull();
    expect(screen.getByRole("row", { name: "Drop BT 201 201" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Weight loss · % 13.8 13.8" })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /^Session/ })).toBeNull();
    expect(screen.queryByRole("row", { name: /^Setup/ })).toBeNull();
    expect(screen.getByText(/^Nothing recorded yet for these roasts: Session, /)).toBeInTheDocument();
  });

  it("deletes a finished roast after asking, and goes back to the log", async () => {
    const user = userEvent.setup();
    const { lot, first, second } = await setUp();
    const { router } = renderApp(`/roasts/${first.id}`);

    await user.click(await screen.findByRole("button", { name: "Delete roast" }));
    expect(screen.getByText("Delete R-001? Its 1000 g go back to Rwanda Inzovu Peaberry. Its photos, cupping and notes go too. This can't be undone.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete roast" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    const left = await call<{ roasts: RoastRecord[] }>("GET", "/api/roast-records");
    expect(left.roasts.map((r) => r.id)).toEqual([second.id]);
    expect((await call<Lot>("GET", `/api/green-lots/${lot.id}`)).stockGrams).toBe(9000);
  });

  it("says so when a roast does not exist", async () => {
    renderApp("/roasts/roast-nope");
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("cupping", () => {
  it("scores SCA-104, adds wheel notes and shows the result on the roast", async () => {
    // The form dates the cupping today; pin today so the rest days below hold.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
    onTestFinished(() => void vi.useRealTimers());
    const user = userEvent.setup();
    const { first } = await setUp();
    const { router } = renderApp(`/roasts/${first.id}/cupping`);

    expect(await screen.findByRole("heading", { level: 1, name: "Cupping" })).toBeInTheDocument();
    for (const [name, score] of [["Fragrance", 7], ["Aroma", 7], ["Flavor", 7], ["Aftertaste", 7], ["Acidity", 6], ["Sweetness", 6], ["Mouthfeel", 6], ["Overall", 6]] as const)
      await user.click(within(screen.getByRole("radiogroup", { name })).getByRole("radio", { name: String(score) }));
    expect(screen.getAllByText("87.00")).toHaveLength(1);
    expect(screen.getByText(/0\.65625 × 52 \+ 52\.75 = 86\.88/)).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Add a fragrance & aroma note" }), "jasm");
    await user.click(await screen.findByRole("option", { name: /Jasmine/ }));
    expect(screen.getByRole("button", { name: "Remove jasmine" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sweet" }));
    await user.click(screen.getByRole("radio", { name: "Light" }));

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${first.id}`));
    expect(await screen.findByText("CUPPED 10 DEC · 5 DAYS REST")).toBeInTheDocument();
    for (const text of ["Fragrance & aroma", "jasmine", "Roast: light", "Main taste: Sweet"])
      expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("keeps a tasting-note wheel and its selection in each section", async () => {
    const user = userEvent.setup();
    const { first } = await setUp();
    renderApp(`/roasts/${first.id}/cupping`);

    const fragrance = within(await screen.findByRole("region", { name: "Fragrance & aroma" }));
    const flavor = within(screen.getByRole("region", { name: "Flavor & aftertaste" }));
    const fragranceWheel = fragrance.getByRole("img", { name: "Fragrance & aroma tasting-note wheel" });
    const flavorWheel = flavor.getByRole("img", { name: "Flavor & aftertaste tasting-note wheel" });
    const fragranceInput = fragrance.getByRole("textbox", { name: "Add a fragrance & aroma note" });
    const flavorInput = flavor.getByRole("textbox", { name: "Add a flavor & aftertaste note" });

    await user.type(fragranceInput, "jasm");
    await user.click(flavorInput);
    expect(fragranceInput).toHaveValue("jasm");
    expect(fragrance.getByRole("img")).toBe(fragranceWheel);
    expect(flavor.getByRole("img")).toBe(flavorWheel);

    await user.click(flavor.getByRole("tab", { name: "Fruity" }));
    expect(flavor.getByRole("tab", { name: "Fruity" })).toHaveFocus();
    for (const name of ["Fragrance intensity", "Aroma intensity", "Flavor intensity", "Aftertaste intensity", "Mouthfeel intensity"])
      expect(screen.getByRole("radiogroup", { name })).toBeInTheDocument();
    const acidityScale = screen.getByRole("radiogroup", { name: "Acidity intensity" });
    vi.spyOn(acidityScale, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, width: 320, height: 36, right: 320, bottom: 36, x: 0, y: 0, toJSON: () => ({}),
    });
    fireEvent.pointerDown(acidityScale, { clientX: 65, button: 0, pointerId: 1, pointerType: "touch" });
    expect(within(acidityScale).getByRole("radio", { name: "Acidity 3" })).toBeChecked();
    fireEvent.pointerMove(acidityScale, { clientX: 250, pointerId: 1, pointerType: "touch" });
    expect(within(acidityScale).getByRole("radio", { name: "Acidity 12" })).toBeChecked();
    fireEvent.pointerUp(acidityScale, { clientX: 250, pointerId: 1, pointerType: "touch" });
    fireEvent.pointerMove(acidityScale, { clientX: 40, pointerId: 1, pointerType: "touch" });
    expect(within(acidityScale).getByRole("radio", { name: "Acidity 12" })).toBeChecked();
    await user.click(flavor.getByRole("button", { name: /^Apple$/ }));
    expect(flavor.getByRole("tab", { name: "Fruity · 1" })).toHaveAttribute("aria-selected", "true");
    expect(fragrance.getByRole("tab", { name: "Floral" })).toHaveAttribute("aria-selected", "true");
    expect(fragrance.queryByRole("button", { name: "Remove apple" })).not.toBeInTheDocument();

    await user.click(fragrance.getByRole("option", { name: /Jasmine/ }));
    expect(fragrance.getByRole("tab", { name: "Floral · 1" })).toBeInTheDocument();
    expect(flavor.queryByRole("button", { name: "Remove jasmine" })).not.toBeInTheDocument();
    expect(flavor.getByRole("button", { name: "Remove apple" })).toBeInTheDocument();
  });

  it("cups the table one roast after another, keeping each roast's picks", async () => {
    const user = userEvent.setup();
    const { first, second } = await setUp();
    const { router } = renderApp(`/cupping/new?roast=${first.id}`);
    const table = await screen.findByRole("region", { name: "Roasts on the cupping table" });
    await user.click(within(screen.getByRole("radiogroup", { name: "Fragrance" })).getByRole("radio", { name: "8" }));
    await user.click(within(table).getByRole("button", { name: /R-002/ }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ roast: second.id }));
    await user.click(within(table).getByRole("button", { name: /R-001/ }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ roast: first.id }));
    expect(within(screen.getByRole("radiogroup", { name: "Fragrance" })).getByRole("radio", { name: "8" })).toBeChecked();

    for (const name of ["Aroma", "Flavor", "Aftertaste", "Acidity", "Sweetness", "Mouthfeel", "Overall"])
      await user.click(within(screen.getByRole("radiogroup", { name })).getByRole("radio", { name: "7" }));
    await user.click(screen.getByRole("button", { name: "Save & go next" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ roast: second.id }));
    expect(within(table).getByRole("button", { name: /R-001/ })).toHaveTextContent("90.25");
    expect(screen.getByRole("button", { name: "Save cupping" })).toBeInTheDocument();
  });

  it("refuses to save until every attribute has a score", async () => {
    const user = userEvent.setup();
    const { first } = await setUp();
    renderApp(`/roasts/${first.id}/cupping`);
    await user.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByText("Pick a score for every attribute.")).toBeInTheDocument();
  });

  it("lists roasts to cup and cuppings so far, and opens the form for the one you pick", async () => {
    const user = userEvent.setup();
    const { first, second } = await setUp();
    await call("PUT", `/api/roast-records/${second.id}/cupping`, cupping());
    const { router } = renderApp("/cupping");
    expect(await screen.findByRole("heading", { level: 1, name: "Cupping" })).toBeInTheDocument();
    expect(screen.getByText("1 cupped · 1 not cupped yet")).toBeInTheDocument();
    const cuppedTable = within(screen.getByRole("table"));
    expect(cuppedTable.getByRole("link", { name: second.number })).toBeInTheDocument();
    expect(cuppedTable.queryByRole("link", { name: first.number })).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Cup this roast" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/cupping/new"));
    expect(router.state.location.search).toEqual({ roast: first.id });
    expect(await screen.findByRole("button", { name: "Save cupping" })).toBeInTheDocument();
  });

  it("cups a roast again on a later day and keeps the earlier cupping", async () => {
    const user = userEvent.setup();
    const { second } = await setUp();
    const earlier = await call<RoastRecord>("PUT", `/api/roast-records/${second.id}/cupping`, cupping());
    const { router } = renderApp(`/cupping/new?roast=${second.id}`);
    expect(await screen.findByText(/You're correcting the .* cupping\./)).toBeInTheDocument();
    expect(within(screen.getByRole("radiogroup", { name: "Overall" })).getByRole("radio", { name: "6" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Cup again today" }));
    expect(screen.getByText(/A new cupping for today\. The .* cupping is kept\./)).toBeInTheDocument();
    expect(within(screen.getByRole("radiogroup", { name: "Overall" })).getByRole("radio", { name: "6" })).not.toBeChecked();
    for (const name of ["Fragrance", "Aroma", "Flavor", "Aftertaste", "Acidity", "Sweetness", "Mouthfeel", "Overall"])
      await user.click(within(screen.getByRole("radiogroup", { name })).getByRole("radio", { name: "8" }));
    await user.click(screen.getByRole("button", { name: /^Save/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/roasts/${second.id}`));
    const list = await screen.findByRole("list", { name: "Earlier cuppings" });
    expect(list).toHaveTextContent(`Earlier: Cupped 10 Dec`);
    expect(earlier.cupping?.cuppedOn).toBe("2026-12-10");
  });

  it("takes the Agtron readings at the cupping table and saves them on the roast", async () => {
    const user = userEvent.setup();
    const { first } = await setUp();
    renderApp(`/cupping/new?roast=${first.id}`);
    const agtron = within(await screen.findByRole("region", { name: "Agtron" }));
    expect(agtron.getByLabelText("Whole bean")).toHaveValue("68");
    expect(agtron.getByLabelText("Ground")).toHaveValue("74");
    await user.clear(agtron.getByLabelText("Whole bean"));
    await user.type(agtron.getByLabelText("Whole bean"), "70");
    await user.clear(agtron.getByLabelText("Ground"));
    for (const name of ["Fragrance", "Aroma", "Flavor", "Aftertaste", "Acidity", "Sweetness", "Mouthfeel", "Overall"])
      await user.click(within(screen.getByRole("radiogroup", { name })).getByRole("radio", { name: "7" }));
    await user.click(screen.getByRole("button", { name: /^Save( cupping)?$/ }));
    await waitFor(async () => expect((await call<RoastRecord>("GET", `/api/roast-records/${first.id}`)).cupping).not.toBeNull());
    const roast = await call<RoastRecord>("GET", `/api/roast-records/${first.id}`);
    expect(roast.colour).toEqual({ bean: 70, ground: null });
    expect(roast.evidence?.states.bean).toBe("CONFIRMED");
    expect(roast.evidence?.states.ground).toBeUndefined();
  });

  it("sends the old cupping address to the new form", async () => {
    const { first } = await setUp();
    const { router } = renderApp(`/roasts/${first.id}/cupping`);
    await waitFor(() => expect(router.state.location.pathname).toBe("/cupping/new"));
    expect(router.state.location.search).toEqual({ roast: first.id });
  });

  it("skips a roast from the cupping queue with undo, restores it, and toggles on the roast page", async () => {
    const user = userEvent.setup();
    const { first, second } = await setUp();
    renderApp("/cupping");

    // Skip R-001 from the cupping list, then undo it.
    await user.click(await screen.findByRole("button", { name: `Skip cupping for ${first.number}` }));
    expect(await screen.findByRole("status")).toHaveTextContent(`Skipped ${first.number}`);
    expect(screen.getByText("No cuppings yet · 1 skipped")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByRole("button", { name: `Skip cupping for ${first.number}` })).toBeInTheDocument());

    // Skip R-001 again: it moves into Skipped (1) and leaves only R-002 on the log's Cup links.
    await user.click(screen.getByRole("button", { name: `Skip cupping for ${first.number}` }));
    expect(await screen.findByText("Skipped (1)")).toBeInTheDocument();
    await user.click(screen.getByText("Skipped (1)"));
    expect(screen.getByRole("button", { name: "Restore to queue" })).toBeInTheDocument();

    // Roast page shows SKIPPED FOR CUPPING and lets you unskip it inline.
    cleanup();
    renderApp(`/roasts/${first.id}`);
    expect(await screen.findByText("SKIPPED FOR CUPPING")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Unskip cupping" }));
    expect(await screen.findByText("NOT CUPPED YET")).toBeInTheDocument();
    expect(second.number).toBe("R-002");
  });

  it("auto-saves cupping drafts to the server across coffee switches and reloads, and supports discard", async () => {
    const user = userEvent.setup();
    const { first, second } = await setUp();
    renderApp(`/cupping/new?roast=${first.id}`);
    const table = await screen.findByRole("region", { name: "Roasts on the cupping table" });

    // Score one attribute on R-001, then switch to R-002 (flushes R-001's draft to the server).
    await user.click(within(screen.getByRole("radiogroup", { name: "Fragrance" })).getByRole("radio", { name: "8" }));
    await user.click(within(table).getByRole("button", { name: /R-002/ }));
    expect(within(table).getByRole("button", { name: /R-001/ })).toHaveTextContent("Draft · 1/8");

    // Score one attribute on R-002 and wait for its draft to sync to the server.
    const r2Frag = screen.getAllByRole("radiogroup", { name: "Fragrance" }).at(-1)!;
    await user.click(within(r2Frag).getByRole("radio", { name: "7" }));
    await waitFor(async () => {
      const r1 = await call<RoastRecord>("GET", `/api/roast-records/${first.id}`);
      const r2 = await call<RoastRecord>("GET", `/api/roast-records/${second.id}`);
      expect(r1.cuppingDraft?.attributes.fragrance).toBe(8);
      expect(r2.cuppingDraft?.attributes.fragrance).toBe(7);
    }, { timeout: 2000 });

    // Simulate opening on another device (fresh render + empty localStorage): both drafts restore from server!
    cleanup();
    window.localStorage.clear();
    renderApp(`/cupping/new?roast=${first.id}`);
    const reloadedTable = await screen.findByRole("region", { name: "Roasts on the cupping table" });
    expect(within(screen.getByRole("radiogroup", { name: "Fragrance" })).getByRole("radio", { name: "8" })).toBeChecked();
    expect(within(reloadedTable).getByRole("button", { name: /R-002/ })).toHaveTextContent("Draft · 1/8");

    // Discard draft on R-001 clears it on the server and unchecks the radio.
    await user.click(screen.getByRole("button", { name: "Discard draft" }));
    await waitFor(() =>
      expect(within(screen.getByRole("radiogroup", { name: "Fragrance" })).getByRole("radio", { name: "8" })).not.toBeChecked(),
    );
    expect((await call<RoastRecord>("GET", `/api/roast-records/${first.id}`)).cuppingDraft).toBeNull();
  });
});

describe("the roast log", () => {
  it("goes straight to cupping a roast that has none, from the table or the panel", async () => {
    const user = userEvent.setup();
    const { first, second } = await setUp();
    await call("PUT", `/api/roast-records/${first.id}/cupping`, cupping());
    const { router } = renderApp("/");
    const table = within(await screen.findByRole("table"));
    expect(table.getAllByRole("link", { name: "Cup" })).toHaveLength(1);
    const panel = within(screen.getByRole("complementary", { name: "Selected roast" }));
    expect(panel.getByRole("link", { name: "Cup this roast" })).toHaveAttribute("href", `/cupping/new?roast=${second.id}`);
    await user.click(table.getByRole("link", { name: "Cup" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/cupping/new"));
    expect(router.state.location.search).toMatchObject({ roast: second.id });
  });

  it("opens a cupped roast's cupping from its score in the panel", async () => {
    const user = userEvent.setup();
    const { first } = await setUp();
    await call("PUT", `/api/roast-records/${first.id}/cupping`, cupping());
    const { router } = renderApp("/");
    const table = within(await screen.findByRole("table"));
    await user.click(table.getByText(first.number));
    const score = within(screen.getByRole("complementary", { name: "Selected roast" })).getByRole("link", { name: /^Score .*Open this cupping$/ });
    expect(score).toHaveAttribute("href", `/cupping/new?roast=${first.id}`);
    await user.click(score);
    await waitFor(() => expect(router.state.location.pathname).toBe("/cupping/new"));
    expect(router.state.location.search).toMatchObject({ roast: first.id });
  });

  it("lists roasts with totals and fills the panel from the picked row", async () => {
    const user = userEvent.setup();
    const { first } = await setUp();
    await call("PUT", `/api/roast-records/${first.id}/cupping`, cupping());
    const { router } = renderApp("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));

    expect(await screen.findByRole("heading", { level: 1, name: "Roast log" })).toBeInTheDocument();
    expect(screen.getByText("All roasters · logging since 5 Dec 2026")).toBeInTheDocument();
    const totals = within(screen.getByRole("region", { name: "Totals" }));
    expect(totals.getByText("Total 2 roasts")).toBeInTheDocument();
    expect(totals.getAllByText("· 50%")).toHaveLength(2);
    expect(screen.getByText("1–2 of 2 · 100 per page")).toBeInTheDocument();

    const panel = () => within(screen.getByRole("complementary", { name: "Selected roast" }));
    expect(panel().getByText("R-002")).toBeInTheDocument();
    expect(panel().getByText("Not cupped yet")).toBeInTheDocument();
    expect(panel().getByText("Process · Washed")).toBeInTheDocument();
    expect(panel().getByText("Variety · Red Bourbon")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "R-001" }));
    expect(panel().getByText("87.00")).toBeInTheDocument();
    expect(panel().getByText("5d rest")).toBeInTheDocument();
    expect(panel().getByText("Air up at first crack.")).toBeInTheDocument();
    expect(panel().getByText("Next roast notes / changes")).toBeInTheDocument();
    expect(panel().getByRole("link", { name: "View roast" })).toHaveAttribute("href", `/roasts/${first.id}`);

    await user.selectOptions(screen.getByRole("combobox", { name: "Score" }), "85+");
    expect(screen.getByText("1–1 of 1 · 100 per page")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Score" }), "");
    await user.type(screen.getByRole("searchbox", { name: "Search roasts" }), "followed");
    expect(screen.getByText("1–1 of 1 · 100 per page")).toBeInTheDocument();
  });

  it("shows all machines on arrival and lets the table narrow to either one and back", async () => {
    const user = userEvent.setup();
    const { lot, roaster, first } = await setUp();
    const bullet = await call<Roaster>("POST", "/api/roasters", { name: "Aillio Bullet" });
    const draft = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: bullet.id, chargeGrams: 833,
      roastDate: "2026-12-24", roastedAt: "2026-12-24T10:00:00Z",
    });
    const third = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
      chargeGrams: 833, roastedGrams: 730, chargeC: 300, dropTempC: 201, dryEndSeconds: null,
      firstCrackSeconds: 460, dropSeconds: 500, colour: { bean: null, ground: null },
      sourceKind: "BLANK", sourceRows: [], rows: [], notes: "", finish: true,
    });
    localStorage.setItem("roast-log.roaster", bullet.id);
    renderApp("/");
    const picker = await screen.findByRole("combobox", { name: "Roaster" });
    const table = within(screen.getByRole("table"));
    expect(picker).toHaveDisplayValue("All");
    expect(table.getAllByText(roaster.name)).toHaveLength(2);
    expect(table.getByText(bullet.name)).toBeVisible();
    expect(screen.getByText("Total 3 roasts")).toBeVisible();
    await user.selectOptions(picker, roaster.id);
    expect(table.queryByText(third.number)).toBeNull();
    expect(table.getByText(first.number)).toBeVisible();
    expect(screen.getByText("2 of 3")).toBeVisible();
    await user.selectOptions(picker, bullet.id);
    expect(table.getByText(third.number)).toBeVisible();
    expect(table.queryByText(first.number)).toBeNull();
    await user.selectOptions(picker, "");
    expect(table.getAllByRole("button", { name: /^R-/ })).toHaveLength(3);
  });

  it("keeps a deleted roaster's roasts in the log and on their own pages", async () => {
    const { roaster, first } = await setUp();
    await call("POST", "/api/roasters", { name: "Bullet R2" });
    await call("DELETE", `/api/roasters/${roaster.id}`);
    renderApp("/");
    expect(await screen.findByText("1–2 of 2 · 100 per page")).toBeInTheDocument();
    expect(screen.getByText("All roasters · logging since 5 Dec 2026")).toBeInTheDocument();
    const roast = await call<RoastRecord>("GET", `/api/roast-records/${first.id}`);
    expect(roast).toMatchObject({ roasterId: roaster.id, roasterName: "Kaleido M10" });
  });

  it("sorts a column ascending, then descending, then back to newest first", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/");
    const numbers = async () => (await screen.findAllByRole("button", { name: /^R-00\d$/ })).map((b) => b.textContent);
    expect(await numbers()).toEqual(["R-002", "R-001"]);
    await user.click(screen.getByRole("button", { name: "Roast" }));
    expect(await numbers()).toEqual(["R-001", "R-002"]);
    await user.click(screen.getByRole("button", { name: "Roast ↑" }));
    expect(await numbers()).toEqual(["R-002", "R-001"]);
    await user.click(screen.getByRole("button", { name: "Roast ↓" }));
    expect(screen.getByRole("button", { name: "Date ↓" })).toBeInTheDocument();
  });

  it("resizes the photo panel from the keyboard within its limits", async () => {
    const user = userEvent.setup();
    await setUp();
    renderApp("/");
    const handle = await screen.findByRole("separator", { name: /resize the photo panel/ });
    expect(handle).toHaveAttribute("aria-valuenow", "480");
    handle.focus();
    await user.keyboard("{ArrowLeft}");
    expect(handle).toHaveAttribute("aria-valuenow", "504");
    for (let i = 0; i < 12; i += 1) await user.keyboard("{ArrowRight}");
    expect(handle).toHaveAttribute("aria-valuenow", "320");
    expect(window.localStorage.getItem("roast-log.panel-width")).toBe("320");
  });

  it("keeps old links working and focuses search from the header", async () => {
    await setUp();
    const { router } = renderApp("/worklist");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    await screen.findByRole("heading", { level: 1, name: "Roast log" });
    await userEvent.setup().click(screen.getByRole("link", { name: "Search" }));
    await waitFor(() => expect(screen.getByRole("searchbox", { name: "Search roasts" })).toHaveFocus());
  });
});
