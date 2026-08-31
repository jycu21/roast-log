import { beforeEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CUP_GOAL_OFFSETS } from "../../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../../entities/roast/generic-v1";
import { M10_CONFIG } from "../../../../entities/roast/machine";
import { resolvePlan } from "../../../../entities/roast/resolve-plan";
import {
  db,
  empiricalStore,
  planningHistoryStore,
  profileStore,
  resetDb,
} from "../../../../test/db";
import { renderApp } from "../../../../test/render";

/**
 * Borrowing a previous roast, through the real dialog.
 *
 * The scenario is the one the feature exists for: a Red Honey nobody has
 * roasted, on a batch profile where several Honeys have been. Every assertion
 * below is about what the SCREEN says — that it offers a choice without
 * forcing one, that a candidate can be judged without opening it, that the
 * commitment takes two clicks, and that the explanation afterwards is honest
 * about who decided what.
 */

const PROFILE = "Kaleido M10:800";

/**
 * A real accepted plan on the 800 g profile for one seeded roast, so it becomes
 * a borrowable starting point the way an actual roast would.
 *
 * The attestation is not a convenience: every seeded roast is a DEMO_FIXTURE,
 * and a demo fixture may never supply numbers to a plan. Turning one into a
 * candidate takes the same act the product requires of an operator — saying
 * that this record is real.
 */
const giveRoastAnAcceptedPlan = (batch: string) => {
  const profile = profileStore.byId(PROFILE)!;
  const roast = db.roasts.find((r) => r.batch === batch)!;
  roast.machineBatchProfileId = profile.id;
  empiricalStore.repository.attestSource({
    id: `attestation-${roast.id}`,
    roastId: roast.id,
    previousClassification: "DEMO_FIXTURE",
    newClassification: "MANUALLY_ATTESTED_REAL",
    changedAt: "2026-08-30T09:00:00.000Z",
    note: null,
  }, null);
  planningHistoryStore.replace({
    roastId: roast.id,
    corrections: [],
    acceptedChange: null,
    planSnapshot: {
      decision: {
        heuristicId: GENERIC_V1.id,
        heuristicVersion: GENERIC_V1.version,
        machineBatchProfileId: profile.id,
        profileRevision: profile.revision,
        cupGoal: "OMNI",
        finalChargeBias: "STANDARD",
        finalEarlyEnergyBias: "STANDARD",
      },
      resolvedPlan: resolvePlan({
        machine: M10_CONFIG,
        profile,
        chargeBias: "STANDARD",
        earlyEnergyBias: "STANDARD",
        cupGoal: CUP_GOAL_OFFSETS.OMNI,
        heuristic: GENERIC_V1,
      }),
    },
  });
  return roast;
};

/** A Red Honey the log has never seen, on a machine that has roasted plenty. */
const newRedHoney = () => {
  const lot = {
    id: "lot-costa-rica-sonora",
    name: "Costa Rica Sonora",
    slug: "costa-rica-sonora",
    origin: "Tarrazú",
    process: "Red Honey",
    processSlug: "red-honey",
    densityGramsPerLitre: 812,
    moisturePct: 10.7,
  };
  const template = db.greenLots[0]!;
  db.greenLots.push({ ...template, ...lot } as typeof template);
  return lot;
};

beforeEach(() => resetDb());

const openPlanFor = async (lotName: string) => {
  const user = userEvent.setup();
  renderApp("/roasts");
  await user.click(await screen.findByRole("button", { name: /^quick entry$/i }));
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByPlaceholderText(/search your green lots/i),
    lotName,
  );
  await user.click(await within(dialog).findByRole("button", { name: new RegExp(lotName) }));
  await user.click(within(dialog).getByRole("button", { name: /plan this roast/i }));
  await within(dialog).findByText(/machine and batch size/i);
  await user.click(await within(dialog).findByRole("button", { name: "Kaleido M10" }));
  await user.click(await within(dialog).findByRole("button", { name: "800 g" }));
  return { user, dialog };
};

describe("the offer, on a coffee with no basis", () => {
  it("says the process is new and offers both ways forward", async () => {
    const lot = newRedHoney();
    giveRoastAnAcceptedPlan("01");
    const { dialog } = await openPlanFor(lot.name);

    expect(await within(dialog).findByText("New process")).toBeVisible();
    expect(
      within(dialog).getByText(/Red Honey — you haven't roasted this process before/),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "Start fresh" }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "Choose previous roast" }),
    ).toBeVisible();
  });

  it("has already resolved the automatic plan — borrowing is optional", async () => {
    const lot = newRedHoney();
    const { dialog } = await openPlanFor(lot.name);

    // The offer sits beside a plan that is already there. Nobody is blocked.
    expect(await within(dialog).findByText("New coffee")).toBeVisible();
    expect(within(dialog).getByLabelText("Charge")).not.toHaveValue("");
    expect(
      within(dialog).getByRole("button", { name: /Save plan/ }),
    ).toBeEnabled();
  });

  it("leaves the plan untouched when the operator starts fresh", async () => {
    const lot = newRedHoney();
    giveRoastAnAcceptedPlan("01");
    const { user, dialog } = await openPlanFor(lot.name);

    const before = ((await within(dialog).findByLabelText("Charge")) as HTMLInputElement)
      .value;
    await user.click(await within(dialog).findByRole("button", { name: "Start fresh" }));

    expect(await within(dialog).findByText("New coffee")).toBeVisible();
    expect(await within(dialog).findByLabelText("Charge")).toHaveValue(before);
    // Nothing borrowed, and nothing on screen claiming otherwise.
    expect(within(dialog).queryByText("Borrowed")).not.toBeInTheDocument();
  });

  it("is unchanged by merely opening and closing the candidate list", async () => {
    const lot = newRedHoney();
    giveRoastAnAcceptedPlan("01");
    const { user, dialog } = await openPlanFor(lot.name);

    const charge = ((await within(dialog).findByLabelText("Charge")) as HTMLInputElement)
      .value;
    const drying = ((await within(dialog).findByLabelText("Drying")) as HTMLInputElement)
      .value;

    await user.click(
      await within(dialog).findByRole("button", { name: "Choose previous roast" }),
    );
    await within(dialog).findByRole("button", { name: "Use as starting point" });
    await user.click(await within(dialog).findByRole("button", { name: "Cancel" }));
    await user.click(await within(dialog).findByRole("button", { name: "Start fresh" }));

    // Looking at a candidate is not choosing one. The plan the planner had
    // already produced is exactly the plan that survives.
    expect(await within(dialog).findByText("New coffee")).toBeVisible();
    expect(await within(dialog).findByLabelText("Charge")).toHaveValue(charge);
    expect(await within(dialog).findByLabelText("Drying")).toHaveValue(drying);
    expect(within(dialog).queryByText("Borrowed")).not.toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/chosen manually/i);
  });
});

describe("the candidate list", () => {
  it("shows enough to judge a roast without opening it", async () => {
    const lot = newRedHoney();
    const source = giveRoastAnAcceptedPlan("01");
    const { user, dialog } = await openPlanFor(lot.name);

    await user.click(
      await within(dialog).findByRole("button", { name: "Choose previous roast" }),
    );

    await within(dialog).findByRole("button", { name: "Use as starting point" });
    const item = dialog.querySelector<HTMLElement>(
      `[data-candidate="${source.id}"]`,
    )!;
    // The lot, its exact process, the batch, the profile, the measurements and
    // the standing — all present before anything is opened.
    expect(within(item).getByText("Ethiopia Guji Uraga")).toBeVisible();
    expect(within(item).getByText(/Natural · Batch 01/)).toBeVisible();
    expect(within(item).getByText(/Kaleido M10 · 800 g/)).toBeVisible();
    expect(within(item).getByText(/Density 724 g\/L · Moisture 10.9%/)).toBeVisible();
    expect(item.dataset.selectable).toBe("YES");
    expect(
      within(item).getByRole("button", { name: "Use as starting point" }),
    ).toBeVisible();

    // It is the ONLY selectable row: the rest of the log sits at 600 g.
    expect(
      dialog.querySelectorAll('[data-selectable="YES"]'),
    ).toHaveLength(1);
  });

  it("shows a different-profile roast as context with no way to select it", async () => {
    const lot = newRedHoney();
    // Seeded roasts sit at 600 g, and none of them may be borrowed onto 800 g.
    const { user, dialog } = await openPlanFor(lot.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Choose previous roast" }),
    );

    const context = await within(dialog).findAllByText(
      "Different batch profile · context only.",
    );
    expect(context.length).toBeGreaterThan(0);
    expect(
      within(context[0]!.closest("li")!).queryByRole("button", {
        name: "Use as starting point",
      }),
    ).not.toBeInTheDocument();
  });
});

describe("committing to a starting guess", () => {
  const borrow = async () => {
    const lot = newRedHoney();
    const source = giveRoastAnAcceptedPlan("01");
    const { user, dialog } = await openPlanFor(lot.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Choose previous roast" }),
    );
    await user.click(
      (await within(dialog).findAllByRole("button", { name: "Use as starting point" }))[0]!,
    );
    return { user, dialog, source };
  };

  it("asks once, in plain words, before anything is borrowed", async () => {
    const { dialog } = await borrow();

    expect(
      await within(dialog).findByText(/Use Roast 01 as a starting guess\?/),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        /does not make the two\s+processes equivalent/i,
      ),
    ).toBeVisible();
  });

  it("cancels back to the list without borrowing anything", async () => {
    const { user, dialog } = await borrow();
    await user.click(await within(dialog).findByRole("button", { name: "Cancel" }));

    expect(
      await within(dialog).findAllByRole("button", { name: "Use as starting point" }),
    ).not.toHaveLength(0);
    expect(
      within(dialog).queryByText(/Use Roast 01 as a starting guess\?/),
    ).not.toBeInTheDocument();
  });

  it("explains the borrowed basis afterwards, and who decided it", async () => {
    const { user, dialog } = await borrow();
    await user.click(
      await within(dialog).findByRole("button", { name: "Use as starting guess" }),
    );

    // THE WORDING THAT MUST SURVIVE. A borrowed plan says "starting guess" and
    // "chosen manually" on the always-visible line — never presenting the
    // source roast as established evidence for this coffee.
    expect(await within(dialog).findByText("Borrowed")).toBeVisible();
    expect(
      within(dialog).getByText(
        /Starting guess from Roast 01 · Ethiopia Guji Uraga · chosen manually/,
      ),
    ).toBeVisible();
    // And never in the vocabulary the same-lot branch owns.
    expect(dialog.textContent).not.toMatch(/Copied from Roast/i);
    expect(dialog.textContent).not.toMatch(/Based on Roast/i);
    expect(dialog.textContent).not.toMatch(/Repeating reference/i);

    await user.click(await within(dialog).findByText(/why this plan\?/i));
    expect(
      await within(dialog).findByText(/No established Red Honey history\./),
    ).toBeVisible();
    expect(
      within(dialog).getByText(/Chosen manually as an intentional starting guess\./),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        /This does not mean the processes are considered equivalent\./,
      ),
    ).toBeVisible();

    // And nothing anywhere claims the two processes are alike, or that this
    // plan rests on Red Honey history.
    expect(dialog.textContent).not.toMatch(/similar process/i);
    expect(dialog.textContent).not.toMatch(/equivalent process/i);
    expect(dialog.textContent).not.toMatch(/based on Red Honey history/i);
  });

  it("can be swapped for a different roast before the roast is logged", async () => {
    const lot = newRedHoney();
    const first = giveRoastAnAcceptedPlan("01");
    const second = giveRoastAnAcceptedPlan("08");
    const { user, dialog } = await openPlanFor(lot.name);

    await user.click(
      await within(dialog).findByRole("button", { name: "Choose previous roast" }),
    );
    // Named explicitly, so the swap below is provably a swap.
    await user.click(
      within(dialog.querySelector<HTMLElement>(`[data-candidate="${first.id}"]`)!)
        .getByRole("button", { name: "Use as starting point" }),
    );
    await user.click(
      await within(dialog).findByRole("button", { name: "Use as starting guess" }),
    );
    expect(
      await within(dialog).findByText(/Starting guess from Roast 01 ·/),
    ).toBeVisible();

    // CHANGING THE CHOICE. Not removing it, not starting over — swapping one
    // borrowed roast for another, which is the ordinary case of picking the
    // wrong row first.
    await user.click(
      await within(dialog).findByRole("button", { name: "Choose a different roast" }),
    );

    const other = dialog.querySelector<HTMLElement>(
      `[data-candidate="${second.id}"]`,
    )!;
    await user.click(
      within(other).getByRole("button", { name: "Use as starting point" }),
    );
    await user.click(
      await within(dialog).findByRole("button", { name: "Use as starting guess" }),
    );

    expect(
      await within(dialog).findByText(
        new RegExp(`Roast 08 · .* · chosen manually`),
      ),
    ).toBeVisible();
    // Only the final choice survives. The first one left nothing behind.
    expect(dialog.textContent).not.toMatch(/Roast 01 ·/);
    expect(db.roasts.filter((r) => r.greenLotId === "lot-costa-rica-sonora"))
      .toHaveLength(0);
  });

  it("can be swapped or dropped before the roast is logged", async () => {
    const { user, dialog } = await borrow();
    await user.click(
      await within(dialog).findByRole("button", { name: "Use as starting guess" }),
    );
    await within(dialog).findByText("Borrowed");

    await user.click(
      await within(dialog).findByRole("button", { name: "Start fresh instead" }),
    );

    expect(await within(dialog).findByText("New coffee")).toBeVisible();
    expect(within(dialog).queryByText("Borrowed")).not.toBeInTheDocument();
    // One roast, whatever the operator changed their mind about on the way.
    expect(db.roasts.filter((r) => r.greenLotId === "lot-costa-rica-sonora")).toHaveLength(0);
  });
});
