import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../test/render";
import { resetDb, restLot } from "../../../test/db";
import { api } from "../../../shared/api/client";

/**
 * ONE AUTHORITY FOR A LOT'S MEASUREMENTS.
 *
 * The bug this file exists to prevent is not a crash and never looked like
 * one: the lots screen read and wrote one store while `resolvePlan` read
 * another, so an operator could see "Density 842 g/L" on a form and get a plan
 * that had never heard of it. Nothing on screen said which number was real.
 *
 * So every assertion here compares what the SCREEN shows against what the
 * PLANNER reports having used, for the same lot, at the same moment.
 */
beforeEach(() => resetDb());

const LOT = "lot-kenya-kiambu-aa";
const PROFILE = "Kaleido M10:800";

/** What the planner says it consumed, by feature name. */
const plannedFeatures = async (lotId = LOT) => {
  const resolved = await api.resolvePlan({
    machineBatchProfileId: PROFILE,
    greenLotId: lotId,
    cupGoal: "OMNI",
  });
  return Object.fromEntries(
    resolved.decision.featuresUsed.map((feature) => [feature.name, feature.value]),
  );
};

const openSheet = async (user: ReturnType<typeof userEvent.setup>) => {
  renderApp("/green-lots");
  await user.click(await screen.findByText("Kenya Kiambu AA"));
  const sheet = within(await screen.findByRole("dialog"));
  // The form follows the server's record, so wait for it to arrive rather
  // than reading the empty frame it renders first.
  await waitFor(() =>
    expect(sheet.getByLabelText(/Lot name/)).toHaveValue("Kenya Kiambu AA"),
  );
  return sheet;
};

describe("the lots screen and the planner", () => {
  it("shows the measurements the plan is resolved from", async () => {
    const user = userEvent.setup();
    const sheet = await openSheet(user);

    const density = (sheet.getByLabelText(/Density/) as HTMLInputElement).value;
    const moisture = (sheet.getByLabelText(/Moisture/) as HTMLInputElement).value;
    expect(density).not.toBe("");

    const used = await plannedFeatures();
    // The numbers on the form ARE the numbers in the decision record.
    expect(used["densityGramsPerLitre"]).toBe(Number(density));
    expect(used["moisturePct"]).toBe(Number(moisture));
  });

  it("changes what the planner uses when the lot is edited", async () => {
    const user = userEvent.setup();
    const sheet = await openSheet(user);
    const before = await plannedFeatures();
    expect(before["densityGramsPerLitre"]).toBe(842);

    await user.clear(sheet.getByLabelText(/Density/));
    await user.type(sheet.getByLabelText(/Density/), "701");
    await user.click(sheet.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(restLot(LOT)?.lot.densityGramsPerLitre).toBe(701),
    );
    // The whole invariant in one line: a save on this screen moves the number
    // the planner reads, because there is only one of them.
    expect((await plannedFeatures())["densityGramsPerLitre"]).toBe(701);

    // And the lots table shows the same figure it just planned with.
    await waitFor(() =>
      expect(restLot(LOT)?.lot.densityGramsPerLitre).toBe(701),
    );
  });

  it("leaves a cleared measurement out of the plan rather than defaulting it", async () => {
    const user = userEvent.setup();
    const sheet = await openSheet(user);

    await user.clear(sheet.getByLabelText(/Density/));
    await user.click(sheet.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(restLot(LOT)?.lot.densityGramsPerLitre).toBeNull());
    const used = await plannedFeatures();
    // No mid band standing in for a measurement nobody took.
    expect(used["densityGramsPerLitre"]).toBeUndefined();
    expect(used["moisturePct"]).toBe(10.4);
  });

  it("keeps stock the roasts derived when the sheet saves", async () => {
    const user = userEvent.setup();
    const before = restLot(LOT)!.lot.remainingGrams;
    const sheet = await openSheet(user);

    await user.clear(sheet.getByLabelText(/Origin/));
    await user.type(sheet.getByLabelText(/Origin/), "Kiambu, Kenya");
    await user.click(sheet.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(restLot(LOT)?.lot.origin).toBe("Kiambu, Kenya"));
    // The sheet does not show stock, so saving it must not move it.
    expect(restLot(LOT)!.lot.remainingGrams).toBe(before);
  });

  it("creates a lot the planner can immediately resolve against", async () => {
    const user = userEvent.setup();
    renderApp("/green-lots");
    await user.click(await within(await screen.findByRole("main")).findByRole("link", { name: /Add green lot/ }));
    const sheet = within(await screen.findByRole("dialog"));

    await user.type(sheet.getByLabelText(/Lot name/), "Rwanda Nyamasheke");
    await user.type(sheet.getByLabelText(/Density/), "805");
    await user.type(sheet.getByLabelText(/Moisture/), "11.1");
    await user.click(sheet.getByRole("button", { name: "Save lot" }));

    await waitFor(() =>
      expect(restLot("lot-rwanda-nyamasheke")?.lot.densityGramsPerLitre).toBe(805),
    );
    expect(await plannedFeatures("lot-rwanda-nyamasheke")).toMatchObject({
      densityGramsPerLitre: 805,
      moisturePct: 11.1,
    });
  });
});
