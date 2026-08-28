import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./render";
import { resetDb } from "./db";

/**
 * The roast system's transport, asserted at the seam that matters.
 *
 * Codex retired the roast GraphQL operations; these prove the UI did not keep a
 * private path back to them, and that the screens do not reconstruct on the
 * client what the REST projections already carry.
 */
beforeEach(() => resetDb());

/**
 * Every request the page made, as method + path.
 *
 * A passthrough spy: it records and then runs the real fetch, so MSW still
 * answers and the screen behaves exactly as it would untested.
 */
const watchRequests = () => {
  const calls: { method: string; url: string }[] = [];
  const real = globalThis.fetch;
  const recorder = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      calls.push({
        method: init?.method ?? (input instanceof Request ? input.method : "GET"),
        url,
      });
      return real(input as never, init);
    });

  return { calls, restore: () => recorder.mockRestore() };
};

describe("no roast GraphQL remains in production code", () => {
  /**
   * The meaningful assertion is not "does the schema mention roasts" — it does,
   * and the file is still the contract for cupping, lots and roasters. It is
   * whether any SHIPPED SCREEN still executes a retired roast operation.
   */
  const productionFiles = execSync(
    "git ls-files 'src/**/*.ts' 'src/**/*.tsx'",
    { cwd: process.cwd(), encoding: "utf8" },
  )
    .split("\n")
    .filter(
      (file) =>
        file &&
        !file.startsWith("src/gql/") &&
        !file.startsWith("src/test/") &&
        !file.endsWith(".test.ts") &&
        !file.endsWith(".test.tsx") &&
        // `git ls-files` still lists a tracked file that has been deleted on
        // disk — which is exactly what happened to the roast GraphQL module.
        existsSync(file),
    );

  const RETIRED = [
    "RoastDetailQuery",
    "RoastListQuery",
    "RoastEntryOptionsQuery",
    "RoastEditOptionsQuery",
    "RoastSiblingsQuery",
    "LogRoastMutation",
    "SaveRoastPlanMutation",
    "UpdateRoastMutation",
    "SetRoastExecutionMutation",
  ];

  it("executes none of the retired roast operations", () => {
    const offenders: string[] = [];
    for (const file of productionFiles) {
      const source = readFileSync(file, "utf8");
      for (const operation of RETIRED)
        if (source.includes(operation)) offenders.push(`${file} → ${operation}`);
    }
    expect(offenders).toEqual([]);
  });

  it("has no roast GraphQL module left to import", () => {
    // Stronger than "nobody calls it": the operations no longer exist.
    expect(existsSync("src/features/roasts/graphql/roasts.graphql.ts")).toBe(
      false,
    );
  });

  it("keeps Apollo out of every roast screen", () => {
    const roastScreens = productionFiles.filter(
      (file) =>
        file.startsWith("src/features/roasts/") ||
        file.startsWith("src/routes/roasts/"),
    );
    expect(roastScreens.length).toBeGreaterThan(10);

    const offenders = roastScreens.filter((file) =>
      /@apollo\/client/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("adds no REST → GraphQL fallback", () => {
    // The failure shape this guards: `catch { return useQuery(...) }`.
    for (const file of productionFiles.filter((f) =>
      f.startsWith("src/features/roasts/"),
    )) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/catch[\s\S]{0,120}useQuery/);
      expect(source).not.toMatch(/fallback[\s\S]{0,40}graphql/i);
    }
  });
});

describe("the roast log uses the list projection", () => {
  it("makes no per-row review, event or source request", async () => {
    const watch = watchRequests();
    renderApp("/roasts");
    await screen.findByText(/roasts shown/);
    await waitFor(() =>
      expect(screen.getAllByText(/Batch|·/).length).toBeGreaterThan(0),
    );
    // Give any stray per-row effect a chance to fire before asserting.
    await new Promise((resolve) => setTimeout(resolve, 150));

    // The log auto-selects a roast and shows its detail pane, so ONE roast's
    // review and events are expected. What must never happen is one pair per
    // listed row — that is the N+1 this asserts against.
    const perRoast = new Set(
      watch.calls
        .map(({ url }) =>
          /\/api\/roasts\/([^/]+)\/(?:review|events)/.exec(url)?.[1],
        )
        .filter((id): id is string => id !== undefined),
    );
    const listedRows = screen.getAllByText(/^\d\d$/).length;
    expect(listedRows).toBeGreaterThan(3);
    expect(perRoast.size).toBeLessThanOrEqual(1);
    watch.restore();
  });

  it("draws the source badge from the row itself", async () => {
    renderApp("/roasts");
    await screen.findByText(/roasts shown/);
    // Seeded roasts are demo fixtures, and the list says so without asking a
    // second endpoint per row.
    await waitFor(() =>
      expect(screen.getAllByText("Demo").length).toBeGreaterThan(0),
    );
  });
});

describe("quick entry creates over REST only", () => {
  it("uses one POST /api/roasts and no plan-save call", async () => {
    const user = userEvent.setup();
    const watch = watchRequests();
    renderApp("/roasts");

    await user.click(await screen.findByRole("button", { name: /^log roast$/i }));
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByPlaceholderText(/search your green lots/i),
      "Brazil",
    );
    await user.click(await within(dialog).findByRole("button", { name: /Brazil/ }));
    await user.click(
      within(dialog).getByRole("button", { name: /save draft/i }),
    );

    await waitFor(() => {
      const creates = watch.calls.filter(
        ({ method, url }) => method === "POST" && /\/api\/roasts$/.test(url),
      );
      expect(creates).toHaveLength(1);
    });

    // No GraphQL round trip at all during creation.
    expect(watch.calls.filter(({ url }) => /graphql/i.test(url))).toEqual([]);
    watch.restore();
  });
});
