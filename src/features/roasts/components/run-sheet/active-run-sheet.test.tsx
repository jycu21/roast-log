import { describe, expect, it, beforeEach, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { resetDb } from "../../../../test/db";

/**
 * The active run sheet, through the real router and the real mock API.
 *
 * Mounted whole rather than in isolation, because the thing under test is a
 * SEQUENCE — start, charge, mark, drop — and the interesting failures are all
 * about what one step leaves behind for the next.
 *
 * `roast-01` is the M10 at 600 g, so it has a batch profile and therefore a
 * sheet. A roast without one gets no sheet at all, which is tested elsewhere.
 */

const ROAST = "/roasts/roast-01/run-sheet";

beforeEach(() => {
  resetDb();
});

const startRoast = async (user: ReturnType<typeof userEvent.setup>) => {
  await screen.findByRole("button", { name: /start roast/i });
  await user.click(screen.getByRole("button", { name: /start roast/i }));
};

const mark = async (
  user: ReturnType<typeof userEvent.setup>,
  name: RegExp,
) => {
  const button = screen.getAllByRole("button", { name }).at(-1)!;
  await user.click(button);
};

const liveButton = (name: RegExp) =>
  screen.getAllByRole("button", { name }).at(-1)!;

describe("entering the active sheet", () => {
  it("opens as a document with a way in", async () => {
    renderApp(ROAST);
    expect(
      await screen.findByRole("button", { name: /start roast/i }),
    ).toBeInTheDocument();
    // Nothing claims a roast is running yet.
    expect(screen.queryByTestId("elapsed")).not.toBeInTheDocument();
  });

  it("shows no elapsed time before charge — not zero", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    expect(await screen.findByTestId("elapsed")).toHaveTextContent("—");
  });

  it("zeroes the clock at charge", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(screen.getByTestId("elapsed")).toHaveTextContent("0:00"),
    );
  });
});

/**
 * THE ASSERTION THIS SLICE EXISTS FOR.
 *
 * Advancing the guide is navigation. If it ever writes, the sheet has started
 * claiming the coffee reached a stage nobody observed.
 */
describe("the guide cursor is not evidence", () => {
  it("writes nothing when Next step is pressed", async () => {
    const user = userEvent.setup();
    const post = vi.spyOn(globalThis, "fetch");
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(screen.getByTestId("elapsed")).toHaveTextContent("0:00"),
    );

    post.mockClear();
    for (let i = 0; i < 5; i += 1)
      await user.click(screen.getByRole("button", { name: /next step/i }));

    const writes = post.mock.calls.filter(([, init]) => {
      const method = (init as RequestInit | undefined)?.method;
      return method != null && method !== "GET";
    });
    expect(writes).toHaveLength(0);
    post.mockRestore();
  });

  it("says out loud that it records nothing", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    expect(
      await screen.findByText(/Moves the guide only\. It records nothing/i),
    ).toBeInTheDocument();
  });

  it("advances the guide without marking anything", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    expect(await screen.findByText(/Guide step 1 of \d+/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /next step/i }));
    expect(screen.getByText(/Guide step 2 of \d+/)).toBeInTheDocument();
    // No milestone acquired a time.
    expect(screen.queryByTestId("marks")).not.toBeInTheDocument();
  });
});

describe("marking milestones", () => {
  it("holds everything measured from charge until there is a charge", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await screen.findAllByRole("button", { name: /^Dry end/ });
    expect(liveButton(/^Dry end/)).toBeDisabled();
    expect(
      liveButton(/^Sustained first crack/),
    ).toBeDisabled();
    expect(liveButton(/^Charge/)).toBeEnabled();
  });

  it("goes inert once its observation exists", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(liveButton(/^Charge/)).toBeDisabled(),
    );
  });

  it("records one event for a double tap", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(screen.getByTestId("elapsed")).toHaveTextContent("0:00"),
    );

    const crack = liveButton(/^Sustained first crack/);
    // Two presses as fast as the DOM allows. The second must not create a
    // second observation of one physical moment.
    await user.click(crack);
    await user.click(crack);

    await waitFor(() =>
      expect(
        liveButton(/^Sustained first crack/),
      ).toBeDisabled(),
    );
    const marks = screen.getByTestId("marks").textContent ?? "";
    expect(marks.match(/sustained first crack/g)).toHaveLength(1);
  });

  it("keeps an isolated crack separate from a sustained one", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(screen.getByTestId("elapsed")).toHaveTextContent("0:00"),
    );
    await mark(user, /^First isolated crack/);
    await waitFor(() =>
      expect(screen.getByTestId("marks")).toHaveTextContent(
        /first isolated crack/i,
      ),
    );
    // Marking the pops does not mark the transition.
    expect(
      liveButton(/^Sustained first crack/),
    ).toBeEnabled();
  });

  it("never opens a modal to mark anything", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(screen.getByTestId("elapsed")).toHaveTextContent("0:00"),
    );
    await mark(user, /^Sustained first crack/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("dry end is optional", () => {
  it("reaches drop with no dry end marked, and says nothing about it", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(screen.getByTestId("elapsed")).toHaveTextContent("0:00"),
    );
    await mark(user, /^Drop/);

    expect(await screen.findByText(/Dropped\./)).toBeInTheDocument();
    // Missing stays missing. Nothing reports the roast as incomplete for it.
    expect(screen.getByTestId("marks")).not.toHaveTextContent(/dry end/i);
    expect(screen.queryByText(/incomplete|missing/i)).not.toBeInTheDocument();
  });
});

describe("ending the roast", () => {
  it("is terminal at drop", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(screen.getByTestId("elapsed")).toHaveTextContent("0:00"),
    );
    await mark(user, /^Drop/);

    expect(await screen.findByText(/Dropped\./)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /next step/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /finish roast/i }),
    ).toBeInTheDocument();
  });

  it("aborts inline, with a reason, and keeps the marks", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await mark(user, /^Charge/);
    await waitFor(() =>
      expect(screen.getByTestId("elapsed")).toHaveTextContent("0:00"),
    );

    await user.click(screen.getByRole("button", { name: /abort roast/i }));
    // Inline panel, not a modal — aborting must not cover the screen.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /machine problem/i }));

    expect(await screen.findByText(/Roast aborted\./)).toBeInTheDocument();
    // The charge it did reach is still on the record.
    expect(screen.getByTestId("marks")).toHaveTextContent(/charge/i);
  });

  it("does not require a drop to abort", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await user.click(screen.getByRole("button", { name: /abort roast/i }));
    await user.click(screen.getByRole("button", { name: /wrong coffee/i }));
    expect(await screen.findByText(/Roast aborted\./)).toBeInTheDocument();
  });
});

describe("what the sheet claims", () => {
  it("banners the starting guess once, not on every row", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    const banner = await screen.findByTestId("starting-guess-banner");
    expect(banner).toHaveTextContent(/has not been validated yet/i);
    expect(screen.getAllByTestId("starting-guess-banner")).toHaveLength(1);
  });

  it("shows a semantic cue, never a clock position, as the current condition", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    const cue = await screen.findByTestId("cue");
    expect(cue.textContent).not.toMatch(/^~?\d+:\d{2}/);
  });

  it("labels the dominant row as the guide, not as the roast's stage", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    // The app has no telemetry. It may say where the OPERATOR is in the
    // instructions; it may not say what the coffee is doing.
    expect(await screen.findByText(/Guide step 1 of \d+/)).toBeInTheDocument();
  });

  it("keeps the machine's own control columns", async () => {
    const user = userEvent.setup();
    renderApp(ROAST);
    await startRoast(user);
    await screen.findByTestId("cue");
    const current = screen.getByText(/Guide step 1 of \d+/).closest("section")!;
    for (const label of ["Heat", "Air", "Drum"])
      expect(within(current).getByText(label)).toBeInTheDocument();
  });
});
