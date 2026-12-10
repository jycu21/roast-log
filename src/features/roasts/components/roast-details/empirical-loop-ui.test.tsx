import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { empiricalStore, resetDb } from "../../../../test/db";
import { api } from "../../../../shared/api/client";

/**
 * The human empirical loop on Roast Detail: attest, attach, defer, conclude.
 *
 * Driven through the real router and the real mock API, because every claim
 * here is about what the SCREEN does — that confirming a source is an act
 * somebody performs rather than a side effect, that an artifact is not shown as
 * stored until it is, and that a picture stays a picture.
 */
beforeEach(() => resetDb());

const ROAST = "roast-01";

const open = async (id: string = ROAST) => {
  const user = userEvent.setup();
  renderApp(`/roasts/${id}`);
  await screen.findByText("What happened");
  return user;
};

const sectionOf = (name: string) =>
  screen.getByRole("heading", { name }).closest("section")!;

const png = (name = "curve.png", body = "PNG-BYTES") =>
  new File([body], name, { type: "image/png" });

describe("confirming what a record is", () => {
  it("shows the current classification in words a roaster reads", async () => {
    await open();
    const what = sectionOf("What happened");
    // The seed is a demo fixture and says so — an unverified or made-up record
    // must never look identical to real evidence.
    await waitFor(() =>
      expect(within(what).getAllByText("Demo").length).toBeGreaterThan(0),
    );
    // In the roaster's words, never the stored constant.
    expect(within(what).queryByText(/DEMO_FIXTURE|UNVERIFIED_HISTORICAL/)).toBeNull();
  });

  it("changes nothing until somebody explicitly confirms it", async () => {
    const user = await open();
    // Attaching an artifact is NOT an attestation.
    await api.attach(ROAST, png(), { kind: "CURVE_SCREENSHOT" });
    await waitFor(() =>
      expect(empiricalStore.reviewFor(ROAST).outcome?.sourceClassification).toBe(
        "DEMO_FIXTURE",
      ),
    );
    // Neither is opening the disclosure.
    const what = sectionOf("What happened");
    await user.click(within(what).getByTestId("confirm-source"));
    expect(empiricalStore.reviewFor(ROAST).outcome?.sourceClassification).toBe(
      "DEMO_FIXTURE",
    );

    await user.click(
      within(what).getByRole("button", { name: "Manually confirmed real" }),
    );
    await waitFor(() =>
      expect(empiricalStore.reviewFor(ROAST).outcome?.sourceClassification).toBe(
        "MANUALLY_ATTESTED_REAL",
      ),
    );
    // And the pane now says so, in the same human words.
    await waitFor(() =>
      expect(
        within(sectionOf("What happened")).getByText("Manually confirmed real"),
      ).toBeInTheDocument(),
    );
  });

  it("does not turn a legacy timing into a live capture", async () => {
    const user = await open();
    const what = sectionOf("What happened");
    // The seeded roast's times predate event capture and are labelled as such.
    const captureLabels = () =>
      within(screen.getByTestId("timeline"))
        .getAllByText(/Legacy|Entered afterward|Captured live|Imported artifact/i)
        .map((node) => node.textContent);
    const before = captureLabels();
    expect(before.join(" ")).not.toMatch(/captured live/i);

    await user.click(within(what).getByTestId("confirm-source"));
    await user.click(
      within(what).getByRole("button", { name: "Manually confirmed real" }),
    );
    await waitFor(() =>
      expect(
        within(sectionOf("What happened")).getByText("Manually confirmed real"),
      ).toBeInTheDocument(),
    );

    // Same labels afterwards. "This roast was real" is not "somebody watched
    // this crack", and the screen must never merge the two.
    expect(captureLabels()).toEqual(before);
    expect(screen.getByTestId("timeline").textContent).not.toMatch(/captured live/i);
    // The stored events still say what they always said.
    expect(
      (await api.roastEvents(ROAST)).map((event) => event.captureSource),
    ).not.toContain("CAPTURED_LIVE");
  });
});

describe("the curve screenshot", () => {
  it("uploads real bytes and offers the stored file", async () => {
    const user = await open();
    const what = sectionOf("What happened");
    expect(within(what).getByText(/nothing attached yet/)).toBeInTheDocument();

    await user.upload(
      within(what).getByLabelText("Choose file"),
      png("batch-01-curve.png", "REAL-PNG-BYTES"),
    );

    await waitFor(() =>
      expect(
        within(sectionOf("What happened")).getByText(/batch-01-curve\.png/),
      ).toBeInTheDocument(),
    );

    const link = within(sectionOf("What happened")).getByRole("link", {
      name: "View attachment",
    });
    const href = link.getAttribute("href")!;
    // A route, never a filesystem path, and no hash on display.
    expect(href).toMatch(/^\/api\/attachments\/[^/]+\/content$/);
    expect(sectionOf("What happened").textContent).not.toMatch(
      /\/(var|tmp|Users)\/|[0-9a-f]{32}/,
    );

    // And it really is the file: the bytes come back byte for byte.
    const response = await fetch(href);
    expect(await response.text()).toBe("REAL-PNG-BYTES");
  });

  it("derives nothing from the picture", async () => {
    const user = await open();
    await user.upload(
      within(sectionOf("What happened")).getByLabelText("Choose file"),
      png(),
    );
    await waitFor(() =>
      expect(
        within(sectionOf("What happened")).getByText(/curve\.png/),
      ).toBeInTheDocument(),
    );

    // No plotted series, no rate of rise, no extracted milestone.
    // Icons are not data. Every decorative glyph in the shell is an inline
    // <svg class="lucide">, so the assertion scopes to anything that is NOT
    // one — a plotted series, an axis, a sparkline.
    const plotted = Array.from(document.querySelectorAll("main svg")).filter(
      (node) => !node.classList.contains("lucide"),
    );
    expect(plotted).toEqual([]);
    expect(document.querySelector("canvas")).toBeNull();
    expect(screen.queryByText(/rate of rise|\bRoR\b|detected|extracted/i)).toBeNull();
    const review = empiricalStore.reviewFor(ROAST);
    expect(review.outcome?.technical).toBeNull();
    for (const key of ["samples", "series", "curve", "ror"])
      expect(review.attachments[0] as object).not.toHaveProperty(key);
  });

  it("claims nothing when the upload fails", async () => {
    const user = await open();
    const what = sectionOf("What happened");
    // An empty file is refused by the server, which is a real refusal path.
    await user.upload(
      within(what).getByLabelText("Choose file"),
      new File([], "empty.png", { type: "image/png" }),
    );

    await waitFor(() =>
      expect(
        screen.getAllByRole("alert").map((node) => node.textContent).join(" "),
      ).toMatch(/empty/i),
    );
    // No fake attachment, and the roast is untouched.
    expect(
      within(sectionOf("What happened")).getByText(/nothing attached yet/),
    ).toBeInTheDocument();
    expect(empiricalStore.reviewFor(ROAST).attachments).toEqual([]);
    expect(screen.getByText(/Batch 01/)).toBeInTheDocument();

    // Retry is possible, with the same control.
    await user.upload(
      within(sectionOf("What happened")).getByLabelText("Choose file"),
      png("retry.png", "SECOND-TRY"),
    );
    await waitFor(() =>
      expect(
        within(sectionOf("What happened")).getByText(/retry\.png/),
      ).toBeInTheDocument(),
    );
  });
});

describe("deferring work on purpose", () => {
  it("creates a task only when the roaster asks for one", async () => {
    const user = await open();
    const next = sectionOf("Next");
    const before = empiricalStore.workItems().length;

    await user.click(within(next).getByTestId("do-later"));
    // Opening the control creates nothing.
    expect(empiricalStore.workItems()).toHaveLength(before);

    await user.click(
      within(next).getByRole("button", { name: "Measure colour later" }),
    );
    await waitFor(() =>
      expect(empiricalStore.workItems()).toHaveLength(before + 1),
    );
    const created = empiricalStore.workItems().at(-1)!;
    expect(created).toMatchObject({
      kind: "MEASURE_ROAST_COLOUR",
      roastId: ROAST,
      status: "PENDING",
      // No date, because the roaster gave none. Not "tomorrow", not a rest
      // period the app decided on.
      actionableAt: null,
    });
  });

  it("stores the roaster's own date and shows it as future, not urgent", async () => {
    const user = await open();
    const next = sectionOf("Next");
    const future = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    await user.click(within(next).getByTestId("do-later"));
    await user.type(within(next).getByLabelText("Actionable from"), future);
    await user.click(within(next).getByRole("button", { name: "Taste later" }));

    // The seed already gives this roast a tasting date of its own, so the
    // assertion is about the one just created, not about the only one.
    //
    // Compared as an INSTANT: the roaster picked a day in their own timezone,
    // and the start of that day is a different UTC date west or east of the
    // meridian. Comparing ISO prefixes would fail on half the planet.
    const expected = new Date(`${future}T00:00`).toISOString();
    await waitFor(() => {
      const dates = empiricalStore
        .workItems()
        .filter((item) => item.kind === "TASTE_ROAST" && item.roastId === ROAST)
        .map((item) => item.actionableAt);
      expect(dates).toContain(expected);
    });

    // And it renders as something that is not yet due.
    await waitFor(() => {
      const rows = within(sectionOf("Next")).getAllByText("Taste roast");
      const state = rows[0]!.closest("div")!.querySelector("[data-work-state]");
      expect(state?.getAttribute("data-work-state")).toBe("FUTURE");
    });
  });
});

describe("concluding an experiment", () => {
  const defineExperiment = () =>
    api.createExperiment({
      hypothesis: "A gentler charge keeps more acidity.",
      baselineRoastId: "roast-02",
      intendedChange: "Charge 8 degrees lower.",
      roastId: ROAST,
      conclusionTask: {},
    });

  it("notes what the roast was testing beside its plan", async () => {
    await defineExperiment();
    await open();
    // One line in PLAN, because a plan read months later without it looks like
    // an ordinary roast that inexplicably differs from its neighbours.
    await waitFor(() =>
      expect(
        within(sectionOf("Plan")).getByText(/A gentler charge keeps more acidity/),
      ).toBeInTheDocument(),
    );
    // The controls stay in NEXT, where the work is.
    expect(
      within(sectionOf("Plan")).queryByRole("button", { name: "supports" }),
    ).toBeNull();
  });

  it("asks what it showed, beside what it was testing", async () => {
    await defineExperiment();
    const user = await open();
    const next = sectionOf("Next");

    await waitFor(() =>
      expect(
        within(next).getByText(/A gentler charge keeps more acidity/),
      ).toBeInTheDocument(),
    );
    expect(within(next).getByText(/Charge 8 degrees lower/)).toBeInTheDocument();
    expect(within(next).getByText(/Baseline/)).toBeInTheDocument();
    expect(
      within(next).getByText(/What did this experiment show\?/),
    ).toBeInTheDocument();

    await user.click(within(next).getByRole("button", { name: "supports" }));

    await waitFor(() =>
      expect(empiricalStore.experimentFor(ROAST)).toMatchObject({
        status: "CONCLUDED",
        conclusion: "SUPPORTS",
      }),
    );
    // And it does not imply the app went and changed anything.
    const after = sectionOf("Next").textContent ?? "";
    expect(after).not.toMatch(/applied|updated the plan|calibrat|promoted/i);
  });

  it("completes the task the conclusion was deferred to", async () => {
    await defineExperiment();
    const user = await open();
    await user.click(
      within(sectionOf("Next")).getByRole("button", { name: "inconclusive" }),
    );
    await waitFor(() => {
      const task = empiricalStore
        .workItems()
        .find((item) => item.kind === "CONCLUDE_EXPERIMENT");
      expect(task?.status).toBe("COMPLETED");
    });
  });
});
