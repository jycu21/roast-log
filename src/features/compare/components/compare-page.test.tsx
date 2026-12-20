import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderApp } from "../../../test/render";
import { withRealApi } from "../../../test/real-api";
import type { Lot, RoastRecord, Roaster } from "../../../shared/api/contracts";

const { app } = withRealApi();

const call = async <T,>(method: string, path: string, body?: unknown): Promise<T> =>
  (await app().handle(new Request(`http://local${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  }))).json() as Promise<T>;

const lotOf = (name: string) => call<Lot>("POST", "/api/green-lots", {
  name, origin: "Ethiopia", region: null, variety: null, altitudeMinM: null, altitudeMaxM: null,
  supplier: null, cropYear: null, receivedDate: null, process: "Natural", receivedGrams: 10000, densityGramsPerLitre: null, moisturePct: null,
});

/** A finished roast with the given moments: [seconds, °C] for TP, dry end, first crack and drop. */
const EXACT = ["chargeC", "turningPointSeconds", "turningPointTempC", "dryEndSeconds", "dryEndTempC", "firstCrackSeconds", "firstCrackTempC", "dropSeconds", "dropTempC"];
const roastOf = async (lot: Lot, roaster: Roaster, grams: number, m: { tp?: [number, number | null]; de?: [number, number | null]; fc: [number, number | null]; drop: [number, number] }, state = "CONFIRMED") => {
  const draft = await call<RoastRecord>("POST", "/api/roast-records", {
    planId: null, lotId: lot.id, roasterId: roaster.id, chargeGrams: grams, roastDate: "2026-12-12", roastedAt: "2026-12-12T10:00:00Z",
  });
  const saved = await call<RoastRecord>("PUT", `/api/roast-records/${draft.id}`, {
    roastedGrams: Math.round(grams * 0.88), chargeGrams: grams, chargeC: 202,
    turningPointSeconds: m.tp?.[0] ?? null, turningPointTempC: m.tp?.[1] ?? null,
    dryEndSeconds: m.de?.[0] ?? null, dryEndTempC: m.de?.[1] ?? null,
    firstCrackSeconds: m.fc[0], firstCrackTempC: m.fc[1], dropSeconds: m.drop[0], dropTempC: m.drop[1],
    colour: { bean: null, ground: null }, sourceKind: "BLANK", sourceRows: [], rows: [], notes: "", finish: true,
    review: { mode: "UNKNOWN", observations: [], states: Object.fromEntries(EXACT.map((key) => [key, state])) },
  });
  expect(saved.draft).toBe(false);
  return saved;
};

const setUp = async () => {
  const [eth, idn] = [await lotOf("Ethiopia Kayon"), await lotOf("Indonesia Ijen")];
  const [roaster] = await call<Roaster[]>("GET", "/api/roasters");
  const a = await roastOf(eth, roaster!, 833, { tp: [64, 96], de: [267, 165], fc: [490, 201], drop: [551, 207] });
  const b = await roastOf(eth, roaster!, 833, { tp: [56, 95], de: [273, 166], fc: [491, 201], drop: [555, 208] });
  const c = await roastOf(eth, roaster!, 833, { fc: [413, null], drop: [472, 214] });
  const d = await roastOf(idn, roaster!, 500, { tp: [59, 108], fc: [384, 199], drop: [395, 201] });
  const rough = await roastOf(eth, roaster!, 833, { tp: [60, 96], de: [270, 165], fc: [495, 201], drop: [560, 207] }, "ESTIMATED");
  await call("PUT", `/api/roast-records/${b.id}/profile`, { name: "V4.3" });
  return { a, b, c, d, rough };
};

describe("Compare roasts", () => {
  it("overlays the ticked roasts' moments, in a chart and a table", async () => {
    const user = userEvent.setup();
    const { a, b, c, d, rough } = await setUp();
    renderApp(`/compare?roasts=${a.id},${b.id}`);

    expect(await screen.findByRole("heading", { level: 1, name: "Compare roasts" })).toBeInTheDocument();
    const list = screen.getByRole("table", { name: "Roasts" });
    expect(within(list).getByRole("checkbox", { name: `${a.number} on the chart` })).toBeChecked();
    expect(within(list).getByRole("checkbox", { name: `${d.number} on the chart` })).not.toBeChecked();
    expect(within(list).getByRole("checkbox", { name: `${c.number} on the chart` })).toBeDisabled();
    expect(within(list).getByRole("checkbox", { name: `${rough.number} on the chart` })).toBeDisabled();
    expect(within(list).getAllByText("Needs an Exact charge BT and two more Exact milestones")).toHaveLength(2);
    expect(screen.getByRole("combobox", { name: "Roaster" })).toHaveDisplayValue("Kaleido M10");

    const chart = screen.getByRole("img", { name: "BT at each roast milestone" });
    expect(within(chart).getByText(`${a.number} · First crack 8:10 · 201 °C`)).toBeInTheDocument();
    expect(within(chart).getByText(`${b.number} · Drop 9:15 · 208 °C`)).toBeInTheDocument();

    const moments = screen.getByRole("table", { name: "Roast milestones" });
    expect(within(moments).getByRole("row", { name: new RegExp(`^${b.number} V4\\.3 202 °C 0:56 · 95 °C 4:33 · 166 °C 8:11 · 201 °C 9:15 · 208 °C 1:04 · 11\\.5%$`) })).toBeInTheDocument();

    await user.click(within(list).getByRole("checkbox", { name: `${d.number} on the chart` }));
    expect(within(screen.getByRole("table", { name: "Roast milestones" })).getByText(d.number)).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Roast milestones" })).getByText("No dry end")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `Take ${a.number} off the chart` }));
    expect(within(screen.getByRole("table", { name: "Roast milestones" })).queryByText(a.number)).not.toBeInTheDocument();
  });

  it("lists what each compared roast cupped as under its milestones", async () => {
    const { a, b } = await setUp();
    await call("PUT", `/api/roast-records/${b.id}/cupping`, {
      cuppedOn: "2026-12-20", cups: 1, nonUniform: 0, defective: 0,
      attributes: { fragrance: 7, aroma: 7, flavour: 7, aftertaste: 7, acidity: 6, sweetness: 6, mouthfeel: 6, overall: 7 },
      aroma: [{ word: "jasmine", family: "Floral", group: "Floral" }], flavour: [{ word: "peach", family: "Fruity", group: "Stone fruit" }],
      acidity: 9, acidityWords: "", sweetness: 10, sweetnessWords: "", mainTastes: ["SWEET"], mouthfeel: [],
      verdict: "MEDIUM", overallImpression: "Clean and sweet.", nextRoast: "Drop 10 s later.",
    });
    renderApp(`/compare?roasts=${a.id},${b.id}`);
    const table = await screen.findByRole("table", { name: "Cupping" });
    const cupped = within(table).getByText(b.number).closest("tr")!;
    expect(cupped).toHaveTextContent("8 d");
    expect(cupped).toHaveTextContent("Medium");
    expect(cupped).toHaveTextContent("jasmine, peach");
    expect(cupped).toHaveTextContent("Clean and sweet.");
    expect(cupped).toHaveTextContent("Drop 10 s later.");
    const open = within(table).getByText(a.number).closest("tr")!;
    expect(open).toHaveTextContent("Not cupped yet");
    expect(within(open).getByRole("link", { name: "Cup it" })).toHaveAttribute("href", `/cupping/new?roast=${a.id}`);
  });

  it("filters the list by coffee, batch size and profile name", async () => {
    const user = userEvent.setup();
    const { a, b, d } = await setUp();
    renderApp("/compare");
    const list = await screen.findByRole("table", { name: "Roasts" });
    await user.type(screen.getByRole("searchbox", { name: "Roast or profile name" }), "v4.3");
    expect(within(list).getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"))).toEqual([`${b.number} on the chart`]);
    await user.clear(screen.getByRole("searchbox", { name: "Roast or profile name" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Batch size" }), "500 g");
    expect(within(list).getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"))).toEqual([`${d.number} on the chart`]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Batch size" }), "All sizes");
    await user.selectOptions(screen.getByRole("combobox", { name: "Coffee" }), "Ethiopia Kayon");
    expect(within(list).queryByRole("checkbox", { name: `${d.number} on the chart` })).not.toBeInTheDocument();
    expect(within(list).getByRole("checkbox", { name: `${a.number} on the chart` })).toBeInTheDocument();
  });

  it("lists the numbers each roast is missing", async () => {
    const user = userEvent.setup();
    const { a, c, d, rough } = await setUp();
    renderApp("/compare");
    await user.click(await screen.findByRole("tab", { name: "Missing numbers" }));
    expect(within(screen.getByRole("table", { name: "Missing numbers" })).getByRole("row", { name: new RegExp(`^${rough.number} .*Charge BT not Exact`) })).toBeInTheDocument();
    const missing = screen.getByRole("table", { name: "Missing numbers" });
    expect(within(missing).getByRole("row", { name: new RegExp(`^${c.number} .*Turning point · Dry end · First crack BT`) })).toBeInTheDocument();
    expect(within(missing).getByRole("row", { name: new RegExp(`^${d.number} .*Dry end`) })).toBeInTheDocument();
    expect(within(missing).queryByText(a.number)).not.toBeInTheDocument();
    expect(within(missing).getAllByRole("link", { name: /Edit/ })[0]).toHaveAttribute("href", expect.stringMatching(/\/roasts\/.+\/record$/));
  });

  it("is reached from the roast log", async () => {
    await setUp();
    renderApp("/");
    expect(await screen.findByRole("link", { name: "Compare roasts" })).toHaveAttribute("href", "/compare");
  });
});
