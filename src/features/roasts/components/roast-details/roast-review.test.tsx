import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { db, empiricalStore, resetDb } from "../../../../test/db";
import { api } from "../../../../shared/api/client";

/**
 * Roast Detail as the post-roast truth surface.
 *
 * Driven through the real router and the real mock API, because the claims
 * worth proving are about what the SCREEN says: that nothing is drawn which was
 * not observed, that a recovered event is visibly retrospective, and that a
 * missed target is never dressed as a defect.
 */
beforeEach(() => resetDb());

const ROAST = "roast-01";
const open = async (id: string = ROAST) => {
  const user = userEvent.setup();
  renderApp(`/roasts/${id}`);
  await screen.findByText("What happened");
  return user;
};

/**
 * The timeline only. A milestone's NAME also appears on the button that offers
 * to correct it, and the two mean different things — one is an observation, the
 * other is an affordance.
 */
const timeline = () => within(screen.getByTestId("timeline"));
const timelineRow = (label: string) =>
  timeline().getByText(label).closest("li")!;

const charge = () =>
  api.recordRoastEvent(ROAST, {
    milestone: "CHARGE",
    occurredAt: "2026-08-28T09:00:00.000Z",
    captureSource: "CAPTURED_LIVE",
  });

const mark = (
  milestone: "DRY_END" | "FIRST_CRACK_START" | "DROP" | "ABORT",
  seconds: number,
  extra: { abortReason?: "MACHINE_PROBLEM" } = {},
) =>
  api.recordRoastEvent(ROAST, {
    milestone,
    occurredAt: new Date(
      Date.parse("2026-08-28T09:00:00.000Z") + seconds * 1000,
    ).toISOString(),
    captureSource: "CAPTURED_LIVE",
    ...extra,
  });

describe("the four sections", () => {
  it("organises the roast as plan, what happened, cup and next", async () => {
    await open();
    for (const heading of ["Plan", "What happened", "Cup", "Next"])
      expect(
        screen.getByRole("heading", { name: heading, level: 3 }),
      ).toBeInTheDocument();
  });
});

describe("no fake graph", () => {
  it("draws no curve, no axes and no rate of rise", async () => {
    await charge();
    await mark("DRY_END", 324);
    await mark("FIRST_CRACK_START", 516);
    await open();
    await waitFor(() => expect(timeline().getByText("Dry end")).toBeInTheDocument());

    // Nothing that reads as a plotted series.
    // Icons are not data. Every decorative glyph in the shell is an inline
    // <svg class="lucide">, so the assertion scopes to anything that is NOT
    // one — a plotted series, an axis, a sparkline.
    const plotted = Array.from(document.querySelectorAll("main svg")).filter(
      (node) => !node.classList.contains("lucide"),
    );
    expect(plotted).toEqual([]);
    expect(document.querySelector("canvas")).toBeNull();
    expect(screen.queryByText(/rate of rise|\bRoR\b/i)).not.toBeInTheDocument();
    // And no leftover placeholder pretending a graph is coming.
    expect(document.querySelector(".curve-hatch")).toBeNull();
  });

  it("treats an attachment as a reference and nothing more", async () => {
    const task = empiricalStore.service.createWorkItem({
      kind: "ATTACH_CURVE_SCREENSHOT",
      roastId: ROAST,
    });
    await api.attach(
      ROAST,
      new File(["PNG-BYTES"], "batch-01.png", { type: "image/png" }),
      { taskId: task.id, kind: "CURVE_SCREENSHOT" },
    );
    await open();
    await waitFor(() =>
      expect(screen.getByText(/batch-01\.png/)).toBeInTheDocument(),
    );
    expect(screen.getByText(/Roast curve/)).toBeInTheDocument();
    // No temperature, milestone or measurement claimed from the picture.
    expect(screen.queryByText(/detected|extracted|from the curve/i)).toBeNull();
  });
});

describe("missing stays missing", () => {
  it("shows no row for a milestone nobody marked", async () => {
    await charge();
    await mark("DROP", 598);
    await open();
    await waitFor(() => expect(timeline().getByText("Drop")).toBeInTheDocument());

    // The migrated historical FC offset is displayed, but no absent Dry end
    // is fabricated and the legacy offset still cannot start a live clock.
    expect(timeline().getByText("Sustained first crack")).toBeInTheDocument();
    expect(timeline().queryByText("Dry end")).toBeNull();
  });

  it("interpolates no phase from the one beside it", async () => {
    await charge();
    await mark("FIRST_CRACK_START", 516);
    await mark("DROP", 598);
    await open();
    await waitFor(() =>
      expect(timeline().getByText("Sustained first crack")).toBeInTheDocument(),
    );

    /**
     * Nobody marked a dry end, so the drying figure can only be this roast's
     * OWN stored value — never the plan's target and never something worked
     * out from the phases either side of it.
     */
    const roast = db.roasts.find((record) => record.id === ROAST)!;
    const drying = screen.getByText("Drying").closest("div")!;
    expect(roast.dryEndSeconds).toBe(346);
    expect(drying.textContent).toContain("5:46");
    // The plan's drying target, which must never become the actual.
    expect(drying.textContent).not.toContain("5:15");
  });

  it("leaves drying empty when the roast holds no dry end at all", async () => {
    const roast = db.roasts.find((record) => record.id === ROAST)!;
    roast.dryEndSeconds = null;
    await charge();
    await mark("FIRST_CRACK_START", 516);
    await mark("DROP", 598);
    await open();
    await waitFor(() =>
      expect(timeline().getByText("Sustained first crack")).toBeInTheDocument(),
    );

    const drying = screen.getByText("Drying").closest("div")!;
    expect(drying.textContent).not.toMatch(/\d+:\d{2}\s*$/);
  });
});

describe("a target miss is not a defect", () => {
  it("states the difference without calling it bad", async () => {
    await charge();
    // Drying at 8:20 against a 5:15–5:35 plan — well outside the window.
    await mark("DRY_END", 500);
    await open();
    await waitFor(() =>
      expect(screen.getByText(/Different from plan is not/i)).toBeInTheDocument(),
    );

    const actual = timeline().getByText("8:20");
    // No flag colour on the value, and none on its row.
    expect(actual.className).not.toMatch(/flag|red|error/);
    const comparison = screen
      .getByText(/Different from plan is not/i)
      .closest("div")!;
    expect(comparison.className).not.toMatch(/flag|red|error/);
    expect(comparison.innerHTML).not.toMatch(/text-flag|bg-flag/);
    // And the table never labels a miss as a failure. (The one use of "bad" on
    // screen is the line saying a miss is NOT one, which is the point.)
    expect(comparison.textContent).not.toMatch(
      /failed|defect|out of range|too (long|short)/i,
    );
  });
});

describe("missed event recovery", () => {
  it("adds a forgotten milestone and marks it retrospective", async () => {
    await charge();
    await mark("FIRST_CRACK_START", 516);
    const user = await open();
    await waitFor(() =>
      expect(timeline().getByText("Sustained first crack")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: /\+ Dry end/i }));
    const field = screen.getByRole("textbox", { name: /Dry end/i });
    await user.type(field, "524");
    expect((field as HTMLInputElement).value).toBe("5:24");
    await user.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => expect(timeline().getByText("Dry end")).toBeInTheDocument());
    // THE POINT: it must not pass as something watched in real time.
    const row = timelineRow("Dry end");
    expect(row.textContent).toMatch(/Entered afterward/i);
    expect(row.textContent).not.toMatch(/Captured live/i);

    // And it really went through the REST event path.
    const events = await api.roastEvents(ROAST);
    const dryEnd = events.find((event) => event.milestone === "DRY_END");
    expect(dryEnd?.captureSource).toBe("ENTERED_AFTERWARD");
    expect(dryEnd?.atSeconds).toBe(324);
  });

  it("corrects a time through PATCH, and says it was corrected", async () => {
    await charge();
    await mark("DRY_END", 324);
    const user = await open();
    await waitFor(() => expect(timeline().getByText("Dry end")).toBeInTheDocument());

    await user.click(screen.getByText(/Correct a time/i));
    await user.click(screen.getByRole("button", { name: "Dry end" }));
    const field = screen.getByRole("textbox", { name: /Dry end — correct/i });
    await user.clear(field);
    await user.type(field, "506");
    await user.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => {
      expect(timelineRow("Dry end").textContent).toMatch(/corrected/i);
    });

    const events = await api.roastEvents(ROAST);
    const dryEnd = events.find((event) => event.milestone === "DRY_END");
    expect(dryEnd?.atSeconds).toBe(306);
    expect(dryEnd?.correctedAt).toEqual(expect.any(String));
    // It began as a live mark; after an edit the number no longer rests on that.
    expect(dryEnd?.initialCaptureSource).toBe("CAPTURED_LIVE");
    expect(dryEnd?.captureSource).toBe("ENTERED_AFTERWARD");
  });
});

describe("an aborted roast", () => {
  it("works with no drop, and is not treated as broken", async () => {
    await charge();
    await mark("DRY_END", 300);
    await mark("ABORT", 420, { abortReason: "MACHINE_PROBLEM" });
    await open();

    await waitFor(() =>
      expect(timeline().getByText("Aborted")).toBeInTheDocument(),
    );
    expect(screen.getAllByText(/machine problem/i).length).toBeGreaterThan(0);
    // What was observed before the abort is kept.
    expect(timeline().getByText("Dry end")).toBeInTheDocument();
    // Not deleted, not corrupt, and not demanding a drop.
    expect(screen.queryByText(/deleted|corrupt|invalid/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /\+ Drop/i })).toBeNull();
  });
});

describe("the plan is the stored snapshot", () => {
  it("shows what the roast was planned against, and says so", async () => {
    // Batch 10 is the seeded roast that actually carries a saved plan.
    await open("roast-10");
    const plan = screen
      .getByRole("heading", { name: "Plan" })
      .closest("section")!;
    expect(
      within(plan).getByText(/As planned at the time/i),
    ).toBeInTheDocument();
    expect(
      within(plan).getByText(/do not rewrite it/i),
    ).toBeInTheDocument();
  });
});

describe("cup keeps three things apart", () => {
  it("shows technical, descriptive and preference as separate axes", async () => {
    await open();
    const cup = screen.getByRole("heading", { name: "Cup" }).closest("section")!;
    expect(within(cup).getByText(/Technical · measured/i)).toBeInTheDocument();
    expect(within(cup).getByText(/Descriptive · sensory/i)).toBeInTheDocument();
    expect(within(cup).getByText(/Preference · goal fit/i)).toBeInTheDocument();
  });

  it("offers no combined roast score", async () => {
    await open();
    const cup = screen.getByRole("heading", { name: "Cup" }).closest("section")!;
    expect(cup.textContent).not.toMatch(/roast score|overall score|total score/i);
  });
});

describe("experiment conclusion", () => {
  it("records a finding without changing the plan", async () => {
    const experiment = empiricalStore.service.createExperiment({
      hypothesis: "Shorter Maillard may restore fruit intensity.",
      baselineRoastId: "roast-02",
      intendedChange: "Maillard target −15 s.",
      roastId: ROAST,
      sourceClassification: "REAL_ARTIFACT",
    });
    empiricalStore.service.createWorkItem({
      kind: "CONCLUDE_EXPERIMENT",
      experimentId: experiment.id,
      roastId: ROAST,
    });

    const user = await open();
    // Scoped to NEXT: the plan section names the experiment in one line too,
    // and this assertion is about the conclusion having its subject beside it.
    const next = () =>
      within(screen.getByRole("heading", { name: "Next" }).closest("section")!);
    await waitFor(() =>
      expect(next().getByText(/Shorter Maillard/)).toBeInTheDocument(),
    );
    // The hypothesis and the intended change sit beside the conclusion.
    expect(next().getByText(/Maillard target −15 s/)).toBeInTheDocument();

    const planBefore = screen
      .getByRole("heading", { name: "Plan" })
      .closest("section")!.textContent;

    await user.click(next().getByRole("button", { name: /supports/i }));
    await waitFor(() =>
      expect(next().getByText(/Conclusion/i)).toBeInTheDocument(),
    );

    // A finding, not a rule change.
    expect(
      screen.getByRole("heading", { name: "Plan" }).closest("section")!
        .textContent,
    ).toBe(planBefore);
    expect(
      (await api.review(ROAST)).experiment?.conclusion,
    ).toBe("SUPPORTS");
  });
});

describe("next", () => {
  it("shows a future task without dressing it as urgent", async () => {
    // The seed already gives this roast a tasting planned for several days
    // out, which is exactly the case worth proving.
    await open();
    const next = () =>
      screen.getByRole("heading", { name: "Next" }).closest("section")!;
    await waitFor(() =>
      expect(within(next()).getByText("Taste roast")).toBeInTheDocument(),
    );

    // Asserted on the state element rather than on concatenated text: rows run
    // together in textContent, so "Now" and "NowTaste" are indistinguishable.
    const stateOf = (label: string) =>
      within(next())
        .getByText(label)
        .closest("div")!
        .querySelector("[data-work-state]")!;

    expect(stateOf("Taste roast").getAttribute("data-work-state")).toBe("FUTURE");
    expect(stateOf("Taste roast").textContent).toMatch(/In \d+ days|Tomorrow/);

    // And the one that CAN be done reads differently.
    expect(stateOf("Attach roast curve").getAttribute("data-work-state")).toBe(
      "ACTIONABLE",
    );
  });

  it("does not list every empty field as a task", async () => {
    await open();
    const next = screen
      .getByRole("heading", { name: "Next" })
      .closest("section")!;
    // Two deferred tasks somebody actually created — not one per blank field.
    // Colour, notes and weights are all empty and none of them is listed.
    expect(within(next).queryByText("Measure roast colour")).toBeNull();
    expect(next.textContent).not.toMatch(/missing field|incomplete|required/i);
  });
});
