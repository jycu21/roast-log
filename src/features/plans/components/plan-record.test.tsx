import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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
    name: "Rwanda Inzovu Peaberry", shortName: "Inzovu PB", origin: "Rwanda", region: null, variety: null,
    altitudeMinM: null, altitudeMaxM: null, supplier: null, cropYear: "2025/26", receivedDate: "2026-10-14",
    process: "Washed", receivedGrams: 10000, densityGramsPerLitre: 782, moisturePct: 10.6,
  });
  const roaster = (await call<Roaster[]>("GET", "/api/roasters")).find((r) => r.name === "Kaleido M10")!;
  await call("PUT", `/api/roasters/${roaster.id}/sizes/1000`, { chargeC: 214, rows: sheet(roaster) });
  return { lot, roaster };
};

describe("plan, record, and the lot", () => {
  it("plans from the machine default, records the roast and locks the plan", async () => {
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

    await user.click(screen.getByRole("button", { name: "Save and record" }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/plans\/plan-.+\/record$/));
    expect(await screen.findByRole("heading", { level: 1, name: "R-001" })).toBeInTheDocument();
    expect(screen.getByText("Saving locks the plan.")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Dry end" }), "4:52");
    await user.type(screen.getByRole("textbox", { name: "First crack" }), "8:34");
    await user.type(screen.getByRole("textbox", { name: "Drop" }), "9:56");
    expect(screen.getByText("7 s later than planned")).toBeInTheDocument();
    expect(screen.getByText("2 s earlier than planned")).toBeInTheDocument();
    expect(screen.getByText("FC+1:22 · 2 s later than planned")).toBeInTheDocument();
    expect(screen.getByText("13.8%")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Roasted weight · g"), "862");
    await user.type(screen.getByLabelText("Agtron whole bean"), "69");
    expect(screen.getAllByText("13.8%")).toHaveLength(2);
    const [, , maillardWhy] = screen.getAllByRole("textbox", { name: "Why" });
    await user.type(maillardWhy!, "Smelled bread early");

    await user.click(screen.getByRole("button", { name: "Save roast" }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/roasts\/roast-/));

    const { roasts } = await call<{ roasts: RoastRecord[] }>("GET", `/api/roast-records?lotId=${lot.id}`);
    const roast = await call<RoastRecord>("GET", `/api/roast-records/${roasts[0]!.id}`);
    expect(roast).toMatchObject({
      number: "R-001", chargeGrams: 1000, roastedGrams: 862, chargeC: 214, dryEndSeconds: 292, firstCrackSeconds: 514,
      dropSeconds: 596, colour: { bean: 69, ground: null }, sourceKind: "PLAN",
    });
    expect(roast.rows.map((r) => r.why)).toEqual(["", "", "Smelled bread early", "", ""]);
    expect(roast.rows[4]!.time).toEqual({ kind: "FC", seconds: 82 });
    const plan = await call<Plan>("GET", `/api/plans/${roast.planId}`);
    expect(plan.roastId).toBe(roast.id);
    expect(plan.sourceKind).toBe("DEFAULT");
  });

  it("shows the lot with its stock, saved profile, plan and roasts", async () => {
    const { lot, roaster } = await setUp();
    const plan = await call<Plan>("POST", "/api/plans", {
      lotId: lot.id, roasterId: roaster.id, grams: 1000, plannedFor: "2026-12-12", sourceKind: "DEFAULT",
      sourceRoastId: null, sourceRows: sheet(roaster), chargeC: 214, rows: sheet(roaster),
    });
    const roast = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: lot.id, roasterId: roaster.id, roastDate: "2026-12-05", roastedGrams: 862, dropTempC: 201,
      dryEndSeconds: 290, firstCrackSeconds: 520, dropSeconds: 590, chargeGrams: 1000, chargeC: 214,
      colour: { bean: null, ground: null }, sourceKind: "BLANK", sourceRows: [], rows: [], notes: "",
    });
    await call("PUT", `/api/roast-records/${roast.id}/profile`);

    renderApp(`/green-lots/${lot.id}`);
    expect(await screen.findByRole("heading", { level: 1, name: /Inzovu PB/ })).toBeInTheDocument();
    expect(screen.getByText("Rwanda Inzovu Peaberry · Washed · 2025/26 crop")).toBeInTheDocument();
    expect(screen.getByText("9.0 of 10.0 kg")).toBeInTheDocument();
    expect(screen.getByText("10.0 kg received · 1.0 kg roasted")).toBeInTheDocument();
    expect(screen.getByText("14 Oct 2026")).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded")).toHaveLength(4);
    expect(screen.getByText("FROM R-001")).toBeInTheDocument();
    expect(screen.getByText("No saved profile yet. Save one from any 800 g roast.")).toBeInTheDocument();
    expect(screen.getByText("12.12")).toBeInTheDocument();
    expect(screen.getByText("1000 G · FROM MACHINE DEFAULT")).toBeInTheDocument();
    expect(screen.getByText("Charge 214 °C · target drop FC+1:20")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Record roast" })).toHaveAttribute("href", `/plans/${plan.id}/record`);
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

  it("lists the lots under Green lots, and opens the one you pick", async () => {
    const user = userEvent.setup();
    const { lot } = await setUp();
    const { router } = renderApp("/green-lots");
    await waitFor(() => expect(router.state.location.pathname).toBe("/lots"));
    expect(await screen.findByRole("heading", { level: 1, name: "Green lots" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "In stock · 1" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("link", { name: new RegExp(`^${lot.shortName ?? lot.name}`) }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/green-lots/${lot.id}`));
  });
});
