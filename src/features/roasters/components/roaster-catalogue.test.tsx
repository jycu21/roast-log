import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../test/render";
import { resetDb } from "../../../test/db";
import { api } from "../../../shared/api/client";

/**
 * The catalogue is something you maintain, and the durable read is what says so.
 *
 * Every assertion here checks the SERVER's answer after the screen acted, not
 * the row the screen drew. A catalogue that renders an added machine while the
 * catalogue the planner reads has never heard of it is the exact failure this
 * feature replaced — the machine list used to live in a mock's memory.
 */
beforeEach(() => resetDb());

const open = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(await screen.findByRole("button", { name: `Edit ${name}` }));
  return within(await screen.findByRole("dialog"));
};

describe("maintaining the machine catalogue", () => {
  it("adds a roaster the catalogue read then reports", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");

    await user.click(await screen.findByRole("button", { name: /Add roaster/ }));
    const sheet = within(await screen.findByRole("dialog"));
    await user.type(sheet.getByLabelText("Name"), "Bullet R1");
    await user.type(sheet.getByLabelText(/Type/), "Drum · induction");
    await user.click(sheet.getByRole("button", { name: "Add roaster" }));

    await waitFor(async () =>
      expect(
        (await api.machines()).map((machine) => machine.name),
      ).toContain("Bullet R1"),
    );

    const added = (await api.machines()).find((m) => m.name === "Bullet R1")!;
    expect(added.legacyTypeText).toBe("Drum · induction");
    expect(added.active).toBe(true);
    // Nothing authored describes it, so it claims no capacity, no traits and no
    // plan — it logs roasts. Asserted because the alternative (inventing a
    // configuration for it) is the failure mode that would look fine on screen.
    expect(added.firstRoastHeuristicId).toBeNull();
    expect(added.heatingTraits).toEqual([]);
    expect(await api.profilesFor(added.id)).toEqual([]);
  });

  it("keeps a renamed machine attached to its authored profiles", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");

    const before = (await api.machines()).find((m) => m.name === "Kaleido M10")!;
    const profilesBefore = await api.profilesFor(before.id);
    expect(profilesBefore.length).toBeGreaterThan(0);

    const sheet = await open(user, "Kaleido M10");
    const name = sheet.getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "M10 · workshop");
    await user.click(sheet.getByRole("button", { name: "Save changes" }));

    await waitFor(async () =>
      expect((await api.machines()).map((m) => m.name)).toContain("M10 · workshop"),
    );
    const renamed = (await api.machines()).find((m) => m.name === "M10 · workshop")!;
    // The rename changed the label and nothing else: same id, same authored
    // configuration, same profiles the planner resolves against.
    expect(renamed.id).toBe(before.id);
    expect(renamed.firstRoastHeuristicId).toBe(before.firstRoastHeuristicId);
    expect(await api.profilesFor(renamed.id)).toEqual(profilesBefore);
  });

  it("retires a machine instead of hiding it from the roasts it ran", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");

    // A machine that has run roasts, because that is the one retiring exists
    // for — the log has to keep being able to say which drum they came off.
    const used = (await api.machines()).find((m) => m.roastCount > 0)!;
    const sheet = await open(user, used.name);
    await user.click(sheet.getByRole("button", { name: "Retired" }));
    await user.click(sheet.getByRole("button", { name: "Save changes" }));

    await waitFor(async () =>
      expect((await api.machines()).find((m) => m.id === used.id)?.active).toBe(false),
    );
    // Still in the catalogue, still counting its roasts. Retiring is not a
    // delete, which is the whole reason the page says so.
    const retired = (await api.machines()).find((m) => m.id === used.id)!;
    expect(retired.roastCount).toBe(used.roastCount);
  });

  it("keeps the status controls aligned and explains why authored machines retire", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");

    const authored = (await api.machines()).find(
      (machine) => machine.name === "Kaleido M2",
    )!;
    expect(authored.roastCount).toBe(0);
    const row = await screen.findByRole("button", { name: `Edit ${authored.name}` });
    // The row states the machine's status as a badge in its own grid track;
    // the sheet's two controls are a segmented pair and still share one width,
    // which is what keeps them from jumping as you toggle between them.
    expect(within(row).getByText("Active")).toBeInTheDocument();

    const sheet = await open(user, authored.name);
    expect(sheet.getByRole("button", { name: "Active" })).toHaveClass("w-[104px]");
    expect(sheet.getByRole("button", { name: "Retired" })).toHaveClass("w-[104px]");
    expect(sheet.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(sheet.getByText(/Owns authored machine configuration/)).toBeInTheDocument();
    await expect(api.deleteMachine(authored.id)).rejects.toThrow(/durable machine configuration/);
  });

  it("refuses to delete a machine that ran roasts, and offers the reason", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");

    const used = (await api.machines()).find((m) => m.roastCount > 0)!;
    const sheet = await open(user, used.name);

    expect(sheet.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(
      sheet.getByText(`Ran ${used.roastCount} roasts — retire it instead of deleting it.`),
    ).toBeInTheDocument();

    // And the transport refuses it too, not merely the screen.
    await expect(api.deleteMachine(used.id)).rejects.toThrow(/Retire it instead/);
  });

  it("deletes a machine that never ran a roast", async () => {
    const user = userEvent.setup();
    const added = await api.addMachine({ name: "Loaner drum", typeText: null });
    expect(added.roastCount).toBe(0);

    renderApp("/roasters");
    const sheet = await open(user, "Loaner drum");
    await user.click(sheet.getByRole("button", { name: "Delete" }));
    // Two steps deliberately: the first click only asks.
    await user.click(sheet.getByRole("button", { name: "Delete for good" }));

    await waitFor(async () =>
      expect((await api.machines()).map((m) => m.name)).not.toContain("Loaner drum"),
    );
  });
});
