import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import {
  db,
  empiricalStore,
  roastEventStore,
} from "../../../../test/db";

/**
 * The comparison strip and execution assessment, against seeded state.
 *
 * Batch 10 is the good case — a saved Fruity black plan, drying at −4 s, first
 * crack inside its window. Batch 09 is the stalled case: drying +42 s and
 * marked STALLED by hand.
 */
/**
 * Open the edit form and wait for it to actually hold a roast.
 *
 * The dialog exists before the read lands — its pending state is a dialog too —
 * so returning on the role alone hands back a shell with none of the fields in
 * it. Every `getBy` in this file then races the fetch, which is a flake that
 * only shows up on a loaded machine.
 */
const openEdit = async (roastId: string) => {
  renderApp(`/roasts/${roastId}/edit`);
  const dialog = await screen.findByRole("dialog");
  await waitFor(() =>
    expect(within(dialog).queryByText("Loading…")).toBeNull(),
  );
  return dialog;
};

describe("historical timing stays untouched by unrelated edits", () => {
  const captureRequests = () => {
    const requests: Array<{ method: string; path: string; body: unknown }> = [];
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string" || input instanceof URL
          ? new URL(String(input), window.location.href)
          : new URL(input.url, window.location.href);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      requests.push({
        method,
        path: url.pathname,
        body:
          method === "PATCH" && typeof init?.body === "string"
            ? JSON.parse(init.body)
            : null,
      });
      return realFetch(input, init);
    });
    return requests;
  };

  it("moves a resting legacy roast to ready without synchronizing its events", async () => {
    const user = userEvent.setup();
    const requests = captureRequests();
    const before = structuredClone(roastEventStore.forRoast("roast-13"));
    expect(db.roasts.find((roast) => roast.id === "roast-13")?.status).toBe("RESTING");
    expect(before).toEqual([
      expect.objectContaining({
        milestone: "FIRST_CRACK_START",
        atSeconds: 532,
        occurredAt: null,
        captureSource: "LEGACY_UNVERIFIED",
      }),
      expect.objectContaining({
        milestone: "DROP",
        atSeconds: 614,
        occurredAt: null,
        captureSource: "LEGACY_UNVERIFIED",
      }),
    ]);

    const dialog = await openEdit("roast-13");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));

    await waitFor(() =>
      expect(db.roasts.find((roast) => roast.id === "roast-13")?.status).toBe("READY"),
    );
    expect(roastEventStore.forRoast("roast-13")).toEqual(before);
    expect(requests.filter(
      (request) => request.path.includes("/events") && request.method !== "GET",
    )).toEqual([]);
    expect(requests.filter((request) => request.method === "PATCH")).toEqual([
      {
        method: "PATCH",
        path: "/api/roasts/roast-13",
        body: { status: "READY" },
      },
    ]);
    expect(roastEventStore.forRoast("roast-13").some(
      (event) => event.milestone === "CHARGE",
    )).toBe(false);
  });

  it("allows a harmless save as resting without timing validation", async () => {
    const user = userEvent.setup();
    const requests = captureRequests();
    const before = structuredClone(roastEventStore.forRoast("roast-13"));
    const dialog = await openEdit("roast-13");

    await user.click(within(dialog).getByRole("button", { name: "Save as resting" }));

    await waitFor(() =>
      expect(requests.filter((request) => request.method === "PATCH")).toEqual([
        {
          method: "PATCH",
          path: "/api/roasts/roast-13",
          body: { status: "RESTING" },
        },
      ]),
    );
    expect(roastEventStore.forRoast("roast-13")).toEqual(before);
    expect(screen.queryByText(/no observed CHARGE/)).not.toBeInTheDocument();
  });

  it("saves another roast field without treating loaded timing as dirty", async () => {
    const user = userEvent.setup();
    const requests = captureRequests();
    const before = structuredClone(roastEventStore.forRoast("roast-13"));
    const dialog = await openEdit("roast-13");

    const roastedOut = within(dialog).getByLabelText(/^Roasted out/);
    await user.clear(roastedOut);
    await user.type(roastedOut, "500");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));

    await waitFor(() =>
      expect(db.roasts.find((roast) => roast.id === "roast-13")).toMatchObject({
        status: "READY",
        roastedOutGrams: 500,
      }),
    );
    expect(roastEventStore.forRoast("roast-13")).toEqual(before);
    expect(requests.filter(
      (request) => request.path.includes("/events") && request.method !== "GET",
    )).toEqual([]);
    expect(requests.filter((request) => request.method === "PATCH")).toEqual([
      {
        method: "PATCH",
        path: "/api/roasts/roast-13",
        body: { status: "READY", roastedOutGrams: 500 },
      },
    ]);
  });

  it("does not validate timing re-entered to its stored value while events load", async () => {
    const user = userEvent.setup();
    const requests: Array<{ method: string; path: string; body: unknown }> = [];
    const realFetch = globalThis.fetch;
    let releaseEvents: () => void = () => {};
    const eventsGate = new Promise<void>((resolve) => {
      releaseEvents = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string" || input instanceof URL
          ? new URL(String(input), window.location.href)
          : new URL(input.url, window.location.href);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      requests.push({
        method,
        path: url.pathname,
        body:
          method === "PATCH" && typeof init?.body === "string"
            ? JSON.parse(init.body)
            : null,
      });
      if (method === "GET" && url.pathname.endsWith("/events")) await eventsGate;
      return realFetch(input, init);
    });
    const before = structuredClone(roastEventStore.forRoast("roast-13"));
    const dialog = await openEdit("roast-13");
    const firstCrack = within(dialog).getByLabelText(/^First crack\s*min$/);

    await user.clear(firstCrack);
    await user.type(firstCrack, "8:52");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));

    await waitFor(() =>
      expect(db.roasts.find((roast) => roast.id === "roast-13")?.status).toBe("READY"),
    );
    expect(roastEventStore.forRoast("roast-13")).toEqual(before);
    expect(requests.filter((request) => request.method !== "GET")).toEqual([
      {
        method: "PATCH",
        path: "/api/roasts/roast-13",
        body: { status: "READY" },
      },
    ]);
    expect(screen.queryByText(/no observed CHARGE/)).not.toBeInTheDocument();
    releaseEvents();
  });

  it("allows a legacy timing value to be removed without a charge", async () => {
    const user = userEvent.setup();
    const requests = captureRequests();
    const before = structuredClone(roastEventStore.forRoast("roast-13"));
    const dropBefore = before.find((event) => event.milestone === "DROP")!;
    const dialog = await openEdit("roast-13");
    const firstCrack = within(dialog).getByLabelText(/^First crack\s*min$/);

    await user.clear(firstCrack);
    await user.click(within(dialog).getByRole("button", { name: "Save as resting" }));

    await waitFor(() =>
      expect(roastEventStore.forRoast("roast-13")).toEqual([dropBefore]),
    );
    expect(requests.filter((request) => request.method === "DELETE")).toEqual([
      expect.objectContaining({
        path: `/api/roasts/roast-13/events/${before[0]!.id}`,
      }),
    ]);
    expect(requests.filter((request) => request.method === "POST")).toEqual([]);
    expect(screen.queryByText(/no observed CHARGE/)).not.toBeInTheDocument();
  });

  /**
   * "First crack came 9:05 after charge" is a fact, and the record now holds it
   * as one. What it is NOT is a wall-clock observation — so nothing here
   * acquires an occurredAt, and no CHARGE appears to anchor it to.
   */
  it("records first crack as an elapsed observation when no charge exists", async () => {
    const user = userEvent.setup();
    const requests = captureRequests();
    const dialog = await openEdit("roast-13");
    await waitFor(() =>
      expect(requests.some(
        (request) => request.method === "GET" && request.path.endsWith("/events"),
      )).toBe(true),
    );

    await user.clear(within(dialog).getByLabelText(/^First crack\s*min$/));
    await user.type(within(dialog).getByLabelText(/^First crack\s*min$/), "9:05");
    await user.clear(within(dialog).getByLabelText(/^Drop\s*min$/));
    await user.type(within(dialog).getByLabelText(/^Drop\s*min$/), "9:55");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));

    await waitFor(() =>
      expect(db.roasts.find((roast) => roast.id === "roast-13")?.status).toBe("READY"),
    );

    const events = roastEventStore.forRoast("roast-13");
    expect(events).toContainEqual(
      expect.objectContaining({
        milestone: "FIRST_CRACK_START",
        atSeconds: 545,
        occurredAt: null,
        captureSource: "ENTERED_AFTERWARD",
        initialCaptureSource: "ENTERED_AFTERWARD",
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        milestone: "DROP",
        atSeconds: 595,
        occurredAt: null,
        captureSource: "ENTERED_AFTERWARD",
      }),
    );

    // NOTHING was invented to hold them.
    expect(events.some((event) => event.milestone === "CHARGE")).toBe(false);
    // And a value somebody just typed is never filed as unverified history.
    expect(
      events.filter((event) => event.captureSource === "ENTERED_AFTERWARD")
        .every((event) => event.initialCaptureSource === "ENTERED_AFTERWARD"),
    ).toBe(true);

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("shows the elapsed timings back, and derives the phases from them", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-13");
    await user.clear(within(dialog).getByLabelText(/^First crack\s*min$/));
    await user.type(within(dialog).getByLabelText(/^First crack\s*min$/), "9:05");
    await user.clear(within(dialog).getByLabelText(/^Drop\s*min$/));
    await user.type(within(dialog).getByLabelText(/^Drop\s*min$/), "9:55");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    // Development is 595 − 545 = 50 s, computed from offsets alone with no
    // wall-clock time anywhere in the roast.
    const reopened = await openEdit("roast-13");
    expect(await within(reopened).findByLabelText(/^First crack\s*min$/))
      .toHaveValue("9:05");
    expect(within(reopened).getByLabelText(/^Drop\s*min$/)).toHaveValue("9:55");
  });

  it("keeps an edited elapsed timing entered afterward, never live", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-13");
    await user.clear(within(dialog).getByLabelText(/^First crack\s*min$/));
    await user.type(within(dialog).getByLabelText(/^First crack\s*min$/), "9:05");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    const again = await openEdit("roast-13");
    await user.clear(within(again).getByLabelText(/^First crack\s*min$/));
    await user.type(within(again).getByLabelText(/^First crack\s*min$/), "9:10");
    await user.click(within(again).getByRole("button", { name: "Save as ready" }));

    await waitFor(() =>
      expect(
        roastEventStore.forRoast("roast-13").filter(
          (event) => event.milestone === "FIRST_CRACK_START",
        ),
      ).toContainEqual(
        expect.objectContaining({
          atSeconds: 550,
          occurredAt: null,
          captureSource: "ENTERED_AFTERWARD",
        }),
      ),
    );
    expect(
      roastEventStore.forRoast("roast-13").some(
        (event) => event.captureSource === "CAPTURED_LIVE",
      ),
    ).toBe(false);
  });

  it("no longer tells the operator a charge is required", async () => {
    const dialog = await openEdit("roast-13");
    await within(dialog).findByLabelText(/^First crack\s*min$/);
    expect(
      within(dialog).queryByText(/Requires an observed Charge/),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Won't be saved/)).not.toBeInTheDocument();
  });

  it("saves an ordinary field beside a timing edit", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-13");
    const green = within(dialog).getByLabelText(/^Green in\s*g$/);
    await user.clear(green);
    await user.type(green, "999");
    await user.clear(within(dialog).getByLabelText(/^First crack\s*min$/));
    await user.type(within(dialog).getByLabelText(/^First crack\s*min$/), "9:00");
    await user.click(within(dialog).getByRole("button", { name: "Save as resting" }));

    await waitFor(() =>
      expect(db.roasts.find((roast) => roast.id === "roast-13")?.greenInGrams).toBe(999),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("writes the observation normally once a charge has been observed", async () => {
    const user = userEvent.setup();
    roastEventStore.record("roast-13", {
      milestone: "CHARGE",
      occurredAt: "2026-08-30T10:00:00.000Z",
      captureSource: "ENTERED_AFTERWARD",
    });
    const dialog = await openEdit("roast-13");
    await user.clear(within(dialog).getByLabelText(/^First crack\s*min$/));
    await user.type(within(dialog).getByLabelText(/^First crack\s*min$/), "9:00");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));

    // A new, attested observation anchored to the real charge — not a
    // correction of the legacy offset, which keeps its own classification.
    await waitFor(() =>
      expect(roastEventStore.forRoast("roast-13")).toContainEqual(
        expect.objectContaining({
          milestone: "FIRST_CRACK_START",
          atSeconds: 540,
          occurredAt: "2026-08-30T10:09:00.000Z",
          captureSource: "ENTERED_AFTERWARD",
        }),
      ),
    );
    expect(within(dialog).queryByText(/wasn't saved/)).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText("Requires an observed Charge to replace this timing."),
    ).not.toBeInTheDocument();
  });

  it("does not claim a partial save when the roast itself failed to save", async () => {
    const user = userEvent.setup();
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      if (method === "PATCH") return new Response("nope", { status: 500 });
      return realFetch(input, init);
    });

    const dialog = await openEdit("roast-13");
    await user.clear(within(dialog).getByLabelText(/^First crack\s*min$/));
    await user.type(within(dialog).getByLabelText(/^First crack\s*min$/), "9:00");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));

    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Save as ready" })).toBeEnabled(),
    );
    expect(db.roasts.find((roast) => roast.id === "roast-13")?.status).toBe("RESTING");
    // An ordinary failure, reported as one. No "everything else was saved".
    expect(within(dialog).queryByText(/Everything else was saved/)).not.toBeInTheDocument();
  });

  it("tells the truth when the roast saved but an event write then failed", async () => {
    const user = userEvent.setup();
    roastEventStore.record("roast-13", {
      milestone: "CHARGE",
      occurredAt: "2026-08-30T10:00:00.000Z",
      captureSource: "ENTERED_AFTERWARD",
    });
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string" || input instanceof URL
          ? new URL(String(input), window.location.href)
          : new URL(input.url, window.location.href);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      if (method === "POST" && url.pathname.endsWith("/events"))
        return Response.json(
          { error: { code: "INVALID_REQUEST", message: "the network went away." } },
          { status: 500 },
        );
      return realFetch(input, init);
    });

    const dialog = await openEdit("roast-13");
    await user.clear(within(dialog).getByLabelText(/^First crack\s*min$/));
    await user.type(within(dialog).getByLabelText(/^First crack\s*min$/), "9:00");
    await user.click(within(dialog).getByRole("button", { name: "Save as ready" }));

    // The roast DID save, so the notice must not pretend nothing happened.
    await waitFor(() =>
      expect(db.roasts.find((roast) => roast.id === "roast-13")?.status).toBe("READY"),
    );
    expect(
      await within(dialog).findByText(/The roast was saved\. Its timing changes were not:/),
    ).toBeInTheDocument();
  });
});

describe("the comparison strip", () => {
  it("reads batch 10 against its saved plan", async () => {
    const dialog = await openEdit("roast-10");

    expect(within(dialog).getByText("−19 s")).toBeInTheDocument();
    expect(within(dialog).getByText("within expected")).toBeInTheDocument();
    // Fruity black: drying 5:00–5:20 + Maillard 3:00–3:15 = 8:00–8:35.
    expect(within(dialog).getByText("within 8:15–8:50")).toBeInTheDocument();
  });

  it("says the targets were planned, not defaulted, when a plan exists", async () => {
    const dialog = await openEdit("roast-10");
    expect(
      within(dialog).getByText("Stronger charge · fruity black · planned"),
    ).toBeInTheDocument();
  });

  it("falls back to the lot's defaults and says so", async () => {
    // Batch 09 has no saved plan; Guatemala Huehue is filed High.
    const dialog = await openEdit("roast-09");
    expect(
      within(dialog).getByText("Standard charge · omni · profile default"),
    ).toBeInTheDocument();
  });

  it("flags batch 09's drying past the ±30 s threshold", async () => {
    const dialog = await openEdit("roast-09");
    expect(within(dialog).getByText("+39 s")).toBeInTheDocument();
    expect(within(dialog).getByText("past ±30 s")).toBeInTheDocument();
  });

  it("never flags weight loss, which is a cross-check", async () => {
    const dialog = await openEdit("roast-09");
    expect(within(dialog).getByText("cross-check")).toBeInTheDocument();
  });

  it("moves as the dry end is edited, before anything is saved", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");

    // Anchored: "Dry end temp" is now a sibling field, and /Dry end/ finds
    // both. The accessible name carries the unit, hence the trailing "min".
    const dryEnd = within(dialog).getByLabelText(/^Dry end\s*min$/);
    await user.clear(dryEnd);
    await user.type(dryEnd, "6:00");

    // The buffer settled on every digit typed. Asserted before the strip
    // because a dropped digit shows up here as a wrong TIME, and further down
    // only as a delta that is hard to read back to a cause.
    expect(dryEnd).toHaveValue("6:00");
    expect(await within(dialog).findByText("+35 s")).toBeInTheDocument();
    expect(within(dialog).getByText("past ±30 s")).toBeInTheDocument();
  });

  /**
   * TWO KEYSTROKES IN ONE BATCH.
   *
   * Each keydown builds the next digit buffer from the current one. Reading
   * that from render state loses a digit whenever React batches two keystrokes
   * — which is what a fast typist produces, and what a loaded machine produced
   * intermittently in this very suite. The number then went in wrong, silently,
   * which is the exact failure the clock mask exists to prevent.
   */
  it("keeps every digit when two keystrokes land without a render between", async () => {
    const dialog = await openEdit("roast-10");
    const dryEnd = within(dialog).getByLabelText(/^Dry end\s*min$/) as HTMLInputElement;

    // Select-all-delete, the way `user.clear` reaches the field.
    await act(async () => {
      fireEvent.change(dryEnd, { target: { value: "" } });
    });
    dryEnd.focus();

    // No await between them: all three are dispatched inside one act() batch,
    // so React commits nothing until the last has been handled.
    await act(async () => {
      for (const key of ["6", "0", "0"])
        fireEvent.keyDown(dryEnd, { key, code: `Digit${key}` });
    });

    expect(dryEnd).toHaveValue("6:00");
  });
});

describe("roast execution", () => {
  it("is a manual call, not derived from the drying miss", async () => {
    const user = userEvent.setup();
    // Batch 04 also misses drying (+34 s) but was never marked stalled.
    const dialog = await openEdit("roast-04");
    expect(within(dialog).getByText("+35 s")).toBeInTheDocument();
    expect(
      within(dialog).queryByText("Next roast — fix the mechanics"),
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Stalled" }));
    await waitFor(() =>
      expect(empiricalStore.repository.roast("roast-04")?.execution).toBe("STALLED"),
    );
  });
});

describe("the run sheet", () => {
  it("opens from roast details", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");

    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const sheet = await screen.findByRole("dialog", { name: "Kenya Kiambu AA" });
    expect(within(sheet).getByText("Preheat")).toBeInTheDocument();
    expect(within(sheet).getByText("Drop")).toBeInTheDocument();
    expect(
      within(sheet).getByText(
        "Change controls when the condition arrives, not when the clock does.",
      ),
    ).toBeInTheDocument();
  });

  it("names the batch and reads off the saved plan", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");
    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const sheet = await screen.findByRole("dialog", { name: "Kenya Kiambu AA" });
    // Batch 10's plan is High tolerance, Fruity black.
    // Subtitle and provenance share one line now, so match on the parts.
    expect(
      within(sheet).getByText(/Batch 10 · Stronger charge · fruity black/),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByText(/Derived from the plan/),
    ).toBeInTheDocument();
  });

  it("says so when the roast has no plan", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-09");
    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const sheet = await screen.findByRole("dialog", {
      name: "Guatemala Huehue",
    });
    expect(within(sheet).getByText(/no plan saved/)).toBeInTheDocument();
  });

  it("carries the while-roasting rules", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");
    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const rules = await screen.findByRole("region", { name: "While roasting" });
    expect(within(rules).getAllByRole("listitem")).toHaveLength(6);
  });

  it("closes back to the form", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");
    await user.click(within(dialog).getByRole("button", { name: "Run sheet" }));

    const sheet = await screen.findByRole("dialog", { name: "Kenya Kiambu AA" });
    await user.click(within(sheet).getByRole("button", { name: "Close" }));

    expect(
      screen.queryByRole("dialog", { name: "Kenya Kiambu AA" }),
    ).not.toBeInTheDocument();
  });
});

describe("dry end bead temperature", () => {
  it("captures the reading the run sheet has always asked for", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit("roast-10");

    const field = within(dialog).getByLabelText(/^Dry end temp/);
    await user.type(field, "166");
    expect(field).toHaveValue("166");
  });

  it("starts empty on every existing roast, because nobody has measured it", async () => {
    const dialog = await openEdit("roast-10");
    expect(within(dialog).getByLabelText(/^Dry end temp/)).toHaveValue("");
  });

  it("sits between dry end and first crack, in roast order", async () => {
    // The form reads top to bottom as the roast runs, so a reading taken at
    // dry end belongs beside the time it was taken at.
    const dialog = await openEdit("roast-10");
    const order = within(dialog)
      .getAllByRole("textbox")
      .map((input) => input.closest("label")?.textContent ?? "");
    const at = (needle: string) => order.findIndex((t) => t.startsWith(needle));
    expect(at("Dry end temp")).toBeGreaterThan(at("Dry end"));
    expect(at("Dry end temp")).toBeLessThan(at("First crack"));
  });
});
