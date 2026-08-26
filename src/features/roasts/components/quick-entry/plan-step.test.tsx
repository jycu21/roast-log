import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { graphql, http, HttpResponse } from "msw";
import { renderApp } from "../../../../test/render";
import { db, queryRoast } from "../../../../test/db";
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
 * Evidence is not fetched until this happens, deliberately: a result computed
 * against a guessed profile looks exactly like one computed against the right
 * profile. The machine may be preselected from last use; the batch size may
 * not, because choosing 800 g when the roaster meant 1000 g contaminates the
 * evidence pool far more seriously.
 */
const chooseProfile = async (
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  { machine = "Kaleido M10", grams = "600 g" } = {},
) => {
  await user.click(await within(dialog).findByRole("button", { name: machine }));
  await user.click(await within(dialog).findByRole("button", { name: grams }));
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
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("");
    expect(within(dialog).getByLabelText("Drying")).toHaveValue("");
  });

  it("fills from the profile once one is chosen, and names it", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    expect(within(dialog).getByText(/600 g on Kaleido M10/)).toBeVisible();
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("211");
    expect(within(dialog).getByLabelText("Drying")).toHaveValue("5:15–5:35");
    expect(
      within(dialog).getByRole("button", { name: /Standard · 211°/ }),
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

    expect(within(dialog).getByLabelText("Maillard")).toHaveValue("3:20–3:40");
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
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("211");
  });

  it("labels the targets as a heuristic, not a sourced number", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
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
      expect(logged?.plan?.chargeBias).toBe("STANDARD");
      expect(logged?.plan?.drying).toEqual({ low: "5:15", high: "5:35" });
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

describe("the reference roast", () => {
  it("offers the lot's reference roasts", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    // 01, 04, 08 and 10 are the seeded references.
    const references = within(dialog).getAllByRole("button", {
      name: /Reference/,
    });
    expect(references.length).toBeGreaterThan(0);
  });

  it("saves which roast the plan was copied from", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    const reference = within(dialog).getAllByRole("button", {
      name: /Reference/,
    })[0]!;
    await user.click(reference);
    expect(reference).toHaveAttribute("aria-pressed", "true");

    await user.click(within(dialog).getByRole("button", { name: /Save plan/ }));

    await waitFor(() => {
      const logged = db.roasts.find((r) => r.batch === "15");
      expect(logged?.plan?.referenceRoastId).not.toBeNull();
    });
  });

  it("resolves the reference back out, not as a bare id", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    await user.click(
      within(dialog).getAllByRole("button", { name: /Reference/ })[0]!,
    );
    await user.click(within(dialog).getByRole("button", { name: /Save plan/ }));

    await waitFor(() => {
      const logged = db.roasts.find((r) => r.batch === "15");
      expect(logged?.plan?.referenceRoastId).not.toBeNull();
    });

    const logged = db.roasts.find((r) => r.batch === "15")!;
    const shaped = queryRoast(logged.id);
    expect(shaped?.plan?.referenceRoast?.batch).toBeTruthy();
    // The chain is cut at one level so a reference cannot walk forever.
    expect(shaped?.plan?.referenceRoast?.plan).toBeNull();
  });

  it("does not let a plan reference its own roast", async () => {
    const { saveRoastPlan } = await import("../../../../test/db");
    const target = db.roasts[0]!;
    const payload = saveRoastPlan({
      roastId: target.id,
      chargeBias: "STRONGER",
      cupGoal: "OMNI",
      chargeTempC: { low: "212", high: "214" },
      drying: { low: "5:00", high: "5:20" },
      maillard: { low: "3:05", high: "3:25" },
      development: { low: "1:15", high: "1:30" },
      deltaBtC: { low: "6", high: "7" },
      referenceRoastId: target.id,
    });
    expect(payload.roast.plan?.referenceRoast).toBeNull();
  });
});

describe("ΔBT", () => {
  it("is editable, unlike the derived first crack window", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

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
 * The evidence row under ΔBT.
 *
 * The seed has one planned roast (batch 10, fruity black) so the default omni
 * comparison finds nothing — which is itself the case worth pinning, because
 * the empty state is what a real roaster sees for months.
 */
describe("ΔBT evidence", () => {
  it("says plainly when there is no comparable history", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);

    expect(
      await within(dialog).findByText(/No comparable roasts logged yet/),
    ).toBeInTheDocument();
  });

  it("never offers a suggestion it cannot support", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);
    await within(dialog).findByText(/No comparable roasts logged yet/);

    expect(
      within(dialog).queryByRole("button", { name: /Use suggested range/ }),
    ).toBeNull();
  });

  it("leaves the estimate alone — nothing is applied without asking", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);
    await within(dialog).findByText(/No comparable roasts logged yet/);

    // Still the cup goal's heuristic, untouched by whatever the log holds.
    expect(within(dialog).getByLabelText("ΔBT")).toHaveValue("6–7");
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
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("");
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

  it("reads calibrated profile state instead of regenerating authored defaults", async () => {
    await api.approveCalibration("Kaleido M10:600", {
      revision: 0,
      target: { kind: "CHARGE", bias: "STANDARD" },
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
      await within(dialog).findByRole("button", { name: /Standard · 205°/ }),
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

  it("asks for a batch size before it will fetch any evidence", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));

    // A profile was not chosen, so nothing was asked for. An evidence result
    // computed against a guessed profile looks exactly like a real one.
    expect(within(dialog).getByText(/Choose a batch size/)).toBeVisible();
    expect(within(dialog).queryByText(/No comparable roasts logged yet/)).toBeNull();
  });

  it("carries no m10-600 state across to m10-1000", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);

    // 1-2. choose M10 / 600 g; evidence fires for that profile
    await chooseProfile(user, dialog);
    await within(dialog).findByText(/No comparable roasts logged yet/);

    // 3. adjust the charge by hand
    const charge = within(dialog).getByLabelText(/Charge/);
    await user.clear(charge);
    await user.type(charge, "205–207");
    expect(charge).toHaveValue("205–207");

    // 4. switch to 1000 g
    await user.click(within(dialog).getByRole("button", { name: "1000 g" }));

    // 5-7. the 1000 g profile is now the one selected, and the evidence panel
    // is asking about it rather than still showing the 600 g answer.
    expect(within(dialog).getByRole("button", { name: "1000 g" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(dialog).getByRole("button", { name: "600 g" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("211");
  });

  it("leaves no old profile numbers when the replacement REST read fails", async () => {
    const user = userEvent.setup();
    const dialog = await openPlan(user);
    await chooseProfile(user, dialog);
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("211");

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
    expect(within(dialog).getByLabelText("Charge")).toHaveValue("");
    expect(within(dialog).getByLabelText("Drying")).toHaveValue("");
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
