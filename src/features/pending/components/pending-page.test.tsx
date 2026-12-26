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

const setUp = async () => {
  const lot = await call<Lot>("POST", "/api/green-lots", {
    name: "Brazil Castanhas", origin: "Brazil", region: null, variety: null, altitudeMinM: null, altitudeMaxM: null,
    supplier: null, cropYear: null, receivedDate: null, process: "Natural", receivedGrams: 5000, densityGramsPerLitre: null, moisturePct: null,
  });
  const [roaster] = await call<Roaster[]>("GET", "/api/roasters");
  const draft = (grams: number, at: string, roastedGrams?: number) => call<RoastRecord>("POST", "/api/roast-records", {
    planId: null, lotId: lot.id, roasterId: roaster!.id, chargeGrams: grams, roastDate: "2026-12-12", roastedAt: at,
    ...(roastedGrams === undefined ? {} : { roastedGrams }),
  });
  const weighed = await draft(627, "2026-12-12T14:07:00+08:00", 550);
  const cooling = await draft(500, "2026-12-12T14:34:00+08:00");
  return { weighed, cooling };
};

describe("Roasts to finish", () => {
  it("includes drafts from both machines in the log count and the linked list", async () => {
    const user = userEvent.setup();
    const { weighed } = await setUp();
    const bullet = await call<Roaster>("POST", "/api/roasters", { name: "Aillio Bullet" });
    const extra = await call<RoastRecord>("POST", "/api/roast-records", {
      planId: null, lotId: weighed.lotId, roasterId: bullet.id, chargeGrams: 833,
      roastDate: "2026-12-12", roastedAt: "2026-12-12T15:00:00+08:00",
    });
    localStorage.setItem("roast-log.roaster", bullet.id);
    renderApp("/");
    await user.click(await screen.findByRole("link", { name: /^3 roasts to finish/ }));
    expect(await screen.findAllByRole("article")).toHaveLength(3);
    expect(screen.getByRole("article", { name: extra.number })).toHaveTextContent("Aillio Bullet");
    expect(screen.getByRole("article", { name: weighed.number })).toHaveTextContent("Kaleido M10");
  });

  it("takes each roasted weight in place, and says what is left on each roast", async () => {
    const user = userEvent.setup();
    const { weighed, cooling } = await setUp();
    renderApp("/pending");
    expect(await screen.findByText("12 Dec · 2 roasts · 1 needs roasted weight")).toBeInTheDocument();

    const open = screen.getByRole("article", { name: cooling.number });
    expect(within(open).getByText("Needs weight")).toBeInTheDocument();
    expect(within(open).getByText("Still to do: roasted weight, times from the photo, Agtron")).toBeInTheDocument();
    const box = within(open).getByRole("textbox", { name: `Roasted weight of ${cooling.number} · g` });
    await user.type(box, "600");
    await user.tab();
    expect(await within(open).findByText("Roasted weight must be less than 500 g.")).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, "440");
    await user.tab();
    expect(await within(open).findByText("Saved. Weight loss 12.0%")).toBeInTheDocument();
    expect(within(open).getByText("Needs details")).toBeInTheDocument();
    expect(within(open).getByText("Still to do: times from the photo, Agtron")).toBeInTheDocument();
    expect((await call<RoastRecord>("GET", `/api/roast-records/${cooling.id}`)).roastedGrams).toBe(440);
    expect(await screen.findByText("12 Dec · 2 roasts · none need roasted weight")).toBeInTheDocument();

    const done = screen.getByRole("article", { name: weighed.number });
    expect(within(done).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(done).getByText("550 g roasted · 12.3% loss")).toBeInTheDocument();
    expect(within(done).getByRole("link", { name: `Finish details for ${weighed.number}` }))
      .toHaveAttribute("href", `/roasts/${weighed.id}/record?pending=true`);
  });
});
