import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, graphql, http, HttpResponse } from "msw";
import { renderApp } from "../../../../test/render";
import { db } from "../../../../test/db";
import { server } from "../../../../test/server";
import { api } from "../../../../shared/api/client";

/**
 * The plan step — quick entry's optional second screen.
 *
 * The load-bearing behaviour is that Skip and Save are equals: a roast logged
 * mid-roast must be able to leave the form without a plan.
 */
const openQuickEntry = async (user: ReturnType<typeof userEvent.setup>) => {
  renderApp("/roasts");
  // Exact: the mobile foot button reads "+ Log roast" and both trees render
  // in jsdom, so a loose matcher finds two.
  await user.click(await screen.findByRole("button", { name: "Log roast" }));
  return screen.findByRole("dialog");
};

const openPlan = async (user: ReturnType<typeof userEvent.setup>) => {
  const dialog = await openQuickEntry(user);
  await user.type(
    within(dialog).getByLabelText(/Bean \/ lot/),
    "Kenya Kiambu AA",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Plan the roast →" }),
  );
  return dialog;
};

/**
 * Choosing the machine and the batch profile.
 *
 * A plan is not resolved until this happens, deliberately: a result computed
 * against a guessed profile looks exactly like one computed against the right
 * profile. The machine may be preselected from last use; the batch size may
 * not, because choosing 800 g when the roaster meant 1000 g contaminates the
 * evidence pool far more seriously.
 */
const chooseProfile = async (
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  { machine = "Kaleido M10", grams = "800 g" } = {},
) => {
  await user.click(await within(dialog).findByRole("button", { name: machine }));
  await user.click(await within(dialog).findByRole("button", { name: grams }));
  // The basis headline is what now marks a settled plan. It replaced the old
  // prose sentence: the operator needs the CATEGORY at a glance, and "New
  // coffee · Starting plan" says it without the resolver's vocabulary.
  await within(dialog).findByText("New coffee");
};

const PLAN_FIELDS = ["Charge", "Drying", "Maillard", "Development", "ΔBT"];

/**
 * An unresolved plan has no numbers AND no boxes.
 *
 * The rows fall back to the derived rendering the phase table already uses for
 * first crack — muted em dashes — rather than to disabled inputs, so this
 * asserts the input is GONE, not merely greyed out. A greyed box still invites
 * a click.
 */
const expectNoPlanNumbers = (dialog: HTMLElement) => {
  for (const label of PLAN_FIELDS)
    expect(within(dialog).queryByLabelText(label)).toBeNull();
  // Six rows, first crack included, every one of them reading as unknown.
  expect(within(dialog).getAllByText("—")).toHaveLength(
    PLAN_FIELDS.length + 1,
  );
};

describe("the plan step", () => {
  it("is reachable from quick entry as a third action", async () => {
    const user = userEvent.setup();
    const dialog = await openQuickEntry(user);

    // All three sit side by side; planning never blocks saving.
    for (const name of ["Cancel", "Save draft", "Plan the roast →"]) {
      expect(within(dialog).getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("opens with NO numbers until a batch profile is chosen", async () => {
    // Every number belongs to a profile. Opening pre-filled was exactly what
    // made them look like properties of the coffee.
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    expect(within(dialog).getByText(/no batch profile chosen yet/i)).toBeVisible();
    expectNoPlanNumbers(dialog);
  });

  it("fills from the REST resolution once a profile is chosen, and names it", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    expect(within(dialog).getByText(/800 g on Kaleido M10/)).toBeVisible();
    // Kenya's measured properties select the stronger charge intention. The
    // profile turns that decision into 213°C on this explicit profile.
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("213");
    expect(within(dialog).getByLabelText("Drying")).toHaveValue("5:15–5:35");
    expect(
      within(dialog).getByRole("button", { name: /Stronger · 213°/ }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("derives the first crack window from drying + Maillard", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await chooseProfile(user, dialog);

    // Profile drying 5:15–5:35 + omni Maillard 3:05–3:25 = 8:20–9:00.
    const firstCrack = within(dialog).getByText("8:20–9:00");
    expect(firstCrack).toBeInTheDocument();
    // Derived rows are text, not inputs — there is nothing to type into.
    expect(firstCrack.tagName).not.toBe("INPUT");
  });

  it("moves the derived window when Maillard is edited", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await chooseProfile(user, dialog);

    const maillard = within(dialog).getByLabelText("Maillard");
    await user.clear(maillard);
    await user.type(maillard, "3:30–3:30");

    expect(await within(dialog).findByText("8:45–9:05")).toBeInTheDocument();
  });

  it("lets the charge-bias chips move the charge, and nothing else", async () => {
    // The bias picks one of the PROFILE's three targets. Drying is the
    // profile's own and does not move with the charge — the old heat-tolerance
    // table coupled them, and nothing measured ever justified that.
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    await user.click(within(dialog).getByRole("button", { name: /Gentler · 209°/ }));

    expect(within(dialog).getByLabelText("Charge")).toHaveValue("209");
    expect(within(dialog).getByLabelText("Drying")).toHaveValue("5:15–5:35");
  });

  it("lets the cup goal reset Maillard, development and ΔBT", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await chooseProfile(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Milk" }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText("Maillard")).toHaveValue("3:20–3:40"),
    );
    expect(within(dialog).getByLabelText("Development")).toHaveValue(
      "1:25–1:35",
    );
    // ΔBT is an editable field now, not derived text.
    expect(within(dialog).getByLabelText("ΔBT")).toHaveValue("7–8");
  });

  it("keeps the charge alone when only the goal changes", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await chooseProfile(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Clarity" }));
    // Charge belongs to the profile and the bias, not to the goal.
    await waitFor(() =>
      expect(within(dialog).getByLabelText("Charge")).toHaveValue("213"),
    );
  });

  it("labels the targets as a heuristic, not a sourced number", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    // Only once there are numbers to label. An empty table that still claims a
    // "starting estimate" is claiming something it does not have.
    expect(
      within(dialog).getByText("starting estimate · heuristic"),
    ).toBeInTheDocument();
  });

  it("saves the roast with no plan when the plan is skipped", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    const before = db.roasts.length;

    await user.click(
      within(dialog).getByRole("button", { name: "Skip the plan" }),
    );

    await waitFor(() => expect(db.roasts.length).toBe(before + 1));
    const logged = db.roasts.find((r) => r.batch === "15");
    expect(logged?.plan).toBeNull();
  });

  it("saves the plan alongside the roast", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    await user.click(within(dialog).getByRole("button", { name: "Milk" }));
    await user.click(
      within(dialog).getByRole("button", { name: /Save plan/ }),
    );

    await waitFor(() => {
      const logged = db.roasts.find((r) => r.batch === "15");
      expect(logged?.plan?.cupGoal).toBe("MILK");
      expect(logged?.plan?.chargeBias).toBe("STRONGER");
      expect(logged?.plan?.drying).toEqual({ low: "5:15", high: "5:35" });
      expect(logged?.machineBatchProfileId).toBe("Kaleido M10:800");
    });
  });

  it("goes back to the bean step without losing the roast", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await user.click(within(dialog).getByRole("button", { name: "← Bean" }));

    expect(
      within(dialog).getByLabelText(/Bean \/ lot/),
    ).toHaveValue("Kenya Kiambu AA");
  });
});

describe("same-lot planning choices", () => {
  it("does not fall back to a default plan when same-profile history is unusable", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));
    await user.click(await within(dialog).findByRole("button", { name: "600 g" }));

    expect(
      await within(dialog).findByText(
        /none of those roasts can be turned into a plan/i,
      ),
    ).toBeVisible();
    expectNoPlanNumbers(dialog);
    expect(within(dialog).getByRole("button", { name: /Save plan/ })).toBeDisabled();
  });

  it("resolves only after the user explicitly chooses to start fresh", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));
    await user.click(await within(dialog).findByRole("button", { name: "600 g" }));
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Start fresh from this profile",
      }),
    );

    expect(await within(dialog).findByText("New coffee")).toBeVisible();
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("213");
    expect(within(dialog).getByRole("button", { name: /Save plan/ })).toBeEnabled();
  });
});

describe("ΔBT", () => {
  it("is editable, unlike the derived first crack window", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    const deltaBt = within(dialog).getByLabelText("ΔBT");
    await user.clear(deltaBt);
    await user.type(deltaBt, "8–9");
    expect(deltaBt).toHaveValue("8–9");

    // First crack has no input at all — it really is drying + Maillard.
    expect(within(dialog).queryByLabelText("First crack (projected)")).toBeNull();
  });

  it("saves the edited value rather than the goal's default", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    const deltaBt = within(dialog).getByLabelText("ΔBT");
    await user.clear(deltaBt);
    await user.type(deltaBt, "8–9");
    await user.click(within(dialog).getByRole("button", { name: /Save plan/ }));

    await waitFor(() => {
      const logged = db.roasts.find((r) => r.batch === "15");
      expect(logged?.plan?.deltaBtC).toEqual({ low: "8", high: "9" });
    });
  });

  it("shows only one batch chip", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    expect(within(dialog).getAllByText(/^Batch \d/)).toHaveLength(1);
  });
});

/**
 * Machine and batch profile, and what stops being true when either changes.
 *
 * The visible bug this replaced was a hardcoded 600 g. The one that outlives it
 * is stale derived state: an evidence result or a resolved number computed
 * against one profile surviving a switch to another. Nothing looks wrong on
 * screen, which is precisely the problem.
 */
describe("choosing the machine and batch profile", () => {
  it("may preselect the last-used machine but never its batch profile", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    expect(
      await within(dialog).findByRole("button", { name: "Kaleido M10" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(await within(dialog).findByRole("button", { name: "600 g" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expectNoPlanNumbers(dialog);
    expect(within(dialog).getByText(/Choose a batch size/)).toBeVisible();
  });

  it("uses REST data even when stale GraphQL machine/profile data is available", async () => {
    let legacyReadCount = 0;
    server.use(
      graphql.query("PlanMachines", () => {
        legacyReadCount += 1;
        return HttpResponse.json({
          data: {
            roasters: [
              {
                id: "stale-machine",
                name: "Stale GraphQL machine",
                active: true,
                firstRoastHeuristicId: "generic-v1",
              },
            ],
          },
        });
      }),
      graphql.query("MachineBatchProfiles", () => {
        legacyReadCount += 1;
        return HttpResponse.json({
          data: {
            machineBatchProfiles: [
              {
                id: "stale-profile",
                machineId: "stale-machine",
                nominalBatchSizeG: 123,
                revision: 99,
                firstRoastHeuristicId: null,
              },
            ],
          },
        });
      }),
    );

    const user = userEvent.setup();
    const dialog = await openPlan(user);
    expect(await within(dialog).findByRole("button", { name: "Kaleido M10" })).toBeVisible();
    expect(within(dialog).queryByRole("button", { name: "Stale GraphQL machine" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "123 g" })).toBeNull();
    expect(legacyReadCount).toBe(0);
  });

  it("does not fall back to GraphQL when the REST machine read fails", async () => {
    let legacyReadCount = 0;
    server.use(
      http.get("/api/machines", () =>
        HttpResponse.json(
          { error: { code: "INVALID_REQUEST", message: "REST unavailable" } },
          { status: 503 },
        ),
      ),
      graphql.query("PlanMachines", () => {
        legacyReadCount += 1;
        return HttpResponse.json({
          data: {
            roasters: [
              {
                id: "fallback-machine",
                name: "GraphQL fallback machine",
                active: true,
                firstRoastHeuristicId: "generic-v1",
              },
            ],
          },
        });
      }),
    );

    const user = userEvent.setup();
    const dialog = await openPlan(user);
    expect(await within(dialog).findByText(/could not load machines/i)).toBeVisible();
    expect(within(dialog).queryByRole("button", { name: "GraphQL fallback machine" })).toBeNull();
    expect(legacyReadCount).toBe(0);
  });

  it("does not fall back to old GraphQL planning reads when REST resolution fails", async () => {
    let legacyReadCount = 0;
    server.use(
      http.post("/api/plans/resolve", () =>
        HttpResponse.json(
          { error: { code: "INVALID_REQUEST", message: "resolver unavailable" } },
          { status: 503 },
        ),
      ),
      graphql.query("ReferenceRoasts", () => {
        legacyReadCount += 1;
        return HttpResponse.json({ data: { roasts: { edges: [] } } });
      }),
      graphql.query("ObservedDeltaBt", () => {
        legacyReadCount += 1;
        return HttpResponse.json({ data: { observedDeltaBt: null } });
      }),
    );

    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));
    await user.click(await within(dialog).findByRole("button", { name: "800 g" }));

    expect(await within(dialog).findByText(/could not resolve this plan from REST/i)).toBeVisible();
    expectNoPlanNumbers(dialog);
    expect(within(dialog).getByRole("button", { name: /Save plan/ })).toBeDisabled();
    expect(legacyReadCount).toBe(0);
  });

  it("reads calibrated profile state instead of regenerating authored defaults", async () => {
    await api.approveCalibration("Kaleido M10:800", {
      revision: 0,
      target: { kind: "CHARGE", bias: "STRONGER" },
      proposedValue: 205,
      evidenceReviewed: {
        measurement: "CHARGE_TEMP_C",
        n: 8,
        distinctLots: 3,
        values: [205, 205, 205],
      },
    });

    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    expect(
      await within(dialog).findByRole("button", { name: /Stronger · 205°/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("205");
  });

  it("offers only the selected machine's profiles", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));

    expect(await within(dialog).findByRole("button", { name: "600 g" })).toBeVisible();
    expect(within(dialog).getByRole("button", { name: "1000 g" })).toBeVisible();
  });

  it("explains a machine with no profiles rather than looking broken", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await user.click(await within(dialog).findByRole("button", { name: /Kaleido M2/ }));

    expect(
      await within(dialog).findByText(/No batch profiles configured yet/),
    ).toBeVisible();
    // And it says the roast can still be logged — the machine is not broken.
    expect(within(dialog).getByText(/still log a roast/)).toBeVisible();
  });

  it("does not request a plan before a batch profile is selected", async () => {
    let resolveCount = 0;
    server.use(
      http.post("/api/plans/resolve", () => {
        resolveCount += 1;
        return HttpResponse.json(
          { error: { code: "INVALID_REQUEST", message: "unexpected request" } },
          { status: 500 },
        );
      }),
    );
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));

    expect(within(dialog).getByText(/Choose a batch size/)).toBeVisible();
    expect(resolveCount).toBe(0);
  });

  it("clears profile-bound values before resolving a replacement profile", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await chooseProfile(user, dialog);

    // 3. adjust the charge by hand
    const charge = within(dialog).getByLabelText(/Charge/);
    await user.clear(charge);
    await user.type(charge, "205–207");
    expect(charge).toHaveValue("205–207");

    const replacement = await api.resolvePlan({
      machineBatchProfileId: "Kaleido M10:1000",
      greenLotId: "lot-kenya-kiambu-aa",
      cupGoal: "OMNI",
    });
    server.use(
      http.post("/api/plans/resolve", async () => {
        await delay(50);
        return HttpResponse.json(replacement);
      }),
    );

    // 4. switch to 1000 g
    await user.click(within(dialog).getByRole("button", { name: "1000 g" }));
    expectNoPlanNumbers(dialog);

    expect(within(dialog).getByRole("button", { name: "1000 g" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(dialog).getByRole("button", { name: "800 g" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await waitFor(() =>
      expect(within(dialog).getByLabelText("Charge")).toHaveValue("213"),
    );
  });

  it("leaves no old profile numbers when the replacement REST read fails", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("213");

    server.use(
      http.get("/api/profiles/:profileId", () =>
        HttpResponse.json(
          { error: { code: "INVALID_REQUEST", message: "profile read failed" } },
          { status: 503 },
        ),
      ),
    );

    await user.click(within(dialog).getByRole("button", { name: "1000 g" }));
    expect(await within(dialog).findByText(/could not load the selected batch profile/i)).toBeVisible();
    expectNoPlanNumbers(dialog);
  });
});

/**
 * Where you land after saving.
 *
 * Always the roast, plan or not. Saving is not the same as being ready to
 * roast — you might be planning several batches ahead — so the run sheet never
 * takes over the screen on save; it stays one click away on the pane.
 */
describe("after quick entry saves", () => {
  const savedRoast = () => db.roasts.find((r) => r.batch === "15");

  it("lands on the roast when a plan was saved, not on the run sheet", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    await user.click(within(dialog).getByRole("button", { name: /Save plan/ }));

    await waitFor(() => expect(savedRoast()?.plan).not.toBeNull());
    // The pane, showing the roast that was just logged.
    expect(await screen.findByRole("link", { name: "Run sheet" })).toBeInTheDocument();
    expect(screen.queryByText("Preheat")).not.toBeInTheDocument();
  });

  it("lands on the roast for a bare draft too", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    await user.click(
      within(dialog).getByRole("button", { name: "Skip the plan" }),
    );

    await waitFor(() => expect(savedRoast()).toBeDefined());
    expect(await screen.findByRole("link", { name: "Run sheet" })).toBeInTheDocument();
    expect(screen.queryByText("Preheat")).not.toBeInTheDocument();
  });
});
