import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderApp } from "../../../test/render";
import { withRealApi } from "../../../test/real-api";
import type { Roaster } from "../../../shared/api/contracts";

const { app } = withRealApi();

const roasters = async (): Promise<Roaster[]> =>
  (await app().handle(new Request("http://local/api/roasters"))).json() as Promise<Roaster[]>;

describe("Roasters", () => {
  it("shows each roaster's card, controls and batch sizes", async () => {
    renderApp("/roasters");
    expect(await screen.findByRole("heading", { level: 1, name: "Roasters" })).toBeInTheDocument();
    expect(screen.getByText("1 machine")).toBeInTheDocument();
    const m10 = screen.getByRole("button", { name: "Kaleido M10" });
    expect(within(m10).getByText("HEAT · AIR · DRUM")).toBeInTheDocument();
    expect(within(m10).getByText("No default sheets")).toBeInTheDocument();
    expect(screen.getAllByRole("textbox", { name: "Name" }).map((input) => (input as HTMLInputElement).value))
      .toEqual(["Heat", "Air", "Drum"]);
    expect(screen.getByRole("button", { name: /^1000 g/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("deletes a roaster after asking, and leaves it off the list", async () => {
    const user = userEvent.setup();
    await app().handle(new Request("http://local/api/roasters", {
      method: "POST", body: JSON.stringify({ name: "Bullet R2" }), headers: { "content-type": "application/json" },
    }));
    renderApp("/roasters");
    await user.click(await screen.findByRole("button", { name: "Bullet R2" }));
    await user.click(screen.getByRole("button", { name: "Delete Bullet R2" }));
    const ask = screen.getByRole("group", { name: "Delete Bullet R2" });
    await user.click(within(ask).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("group", { name: "Delete Bullet R2" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete Bullet R2" }));
    await user.click(within(screen.getByRole("group", { name: "Delete Bullet R2" })).getByRole("button", { name: "Delete Bullet R2" }));
    expect(await screen.findByText("1 machine")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bullet R2" })).not.toBeInTheDocument();
    expect((await roasters()).map((r) => r.name)).toEqual(["Kaleido M10"]);
  });

  it("makes the picked batch size the default for every coffee", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    await user.click(await screen.findByRole("button", { name: /^800 g/ }));
    await user.click(screen.getByRole("button", { name: "Make default for every coffee" }));
    expect(await screen.findByText("Default for every coffee")).toBeInTheDocument();
    const m10 = (await roasters()).find(r => r.name === "Kaleido M10")!;
    expect(m10.sizes.find(s => s.slotId === m10.defaultSlotId)?.grams).toBe(800);
  });

  it("adds a batch size, and says so when the weight is not usable", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    const input = await screen.findByPlaceholderText("e.g. 750");
    await user.type(input, "50");
    await user.click(screen.getByRole("button", { name: "Add size" }));
    expect(screen.getByText("Enter a batch weight in whole grams.")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "1000");
    await user.click(screen.getByRole("button", { name: "Add size" }));
    expect(screen.getByText("1000 g already exists.")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "750");
    await user.click(screen.getByRole("button", { name: "Add size" }));
    expect(await screen.findByRole("heading", { level: 2, name: "750 g" })).toBeInTheDocument();
    const m10 = (await roasters()).find((r) => r.name === "Kaleido M10")!;
    expect(m10.sizes.map((s) => s.grams)).toContain(750);
  });

  it("builds and saves a default run sheet, with times parsed where they are typed", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    await screen.findByRole("heading", { level: 2, name: "1000 g" });
    await user.type(screen.getByLabelText("Charge BT · °C"), "212");
    await user.click(screen.getByRole("button", { name: "Add step" }));
    expect(screen.getByRole("button", { name: "Add step" })).toBeDisabled();
    expect(screen.getByText("Type the new step's time to put it on the sheet.")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Time" }), "fc+0:40{Enter}");
    await user.click(screen.getByRole("button", { name: "Add step" }));
    expect(screen.getAllByRole("textbox", { name: "Time" }).at(-1)).toHaveValue("");
    await user.type(screen.getAllByRole("textbox", { name: "Time" }).at(-1)!, "0:00{Enter}");
    const stages = screen.getAllByRole("combobox", { name: "Stage" });
    await user.type(stages[0]!, "Charge");
    await user.type(stages[1]!, "Development");
    const heat = screen.getAllByRole("textbox", { name: "Heat" });
    await user.type(heat[0]!, "70{Enter}");
    expect(screen.getAllByRole("textbox", { name: "Heat" })[1]).toHaveAttribute("placeholder", "70");
    expect(screen.getAllByRole("textbox", { name: "Heat" })[1]).toHaveAttribute("inputmode", "decimal");
    await user.click(screen.getByRole("button", { name: "Save sheet" }));

    await waitFor(async () => {
      const size = (await roasters()).find((r) => r.name === "Kaleido M10")!.sizes.find((s) => s.grams === 1000)!;
      expect(size.chargeC).toBe(212);
      expect(size.rows?.map((row) => [row.time, row.stage])).toEqual([
        [{ kind: "CLOCK", seconds: 0 }, "Charge"],
        [{ kind: "FC", seconds: 40 }, "Development"],
      ]);
      expect(Object.values(size.rows![0]!.settings)).toContain(70);
    });
    expect(await screen.findByRole("button", { name: "1000 g, Charge BT 212 °C · 2 steps" })).toBeInTheDocument();
  });

  it("types the colon in for you, and refuses a time it cannot read", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    await screen.findByRole("heading", { level: 2, name: "1000 g" });
    await user.click(screen.getByRole("button", { name: "Add step" }));
    const time = screen.getByRole("textbox", { name: "Time" });
    await user.type(time, "soon");
    expect(time).toHaveValue("");
    await user.type(time, "860{Enter}");
    expect(time).toHaveValue("8:60");
    expect(time).toHaveAttribute("aria-invalid", "true");
  });

  it("takes times on the number pad, and counts one from first crack with the FC+ toggle", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    await screen.findByRole("heading", { level: 2, name: "1000 g" });
    await user.click(screen.getByRole("button", { name: "Add step" }));
    const time = screen.getByRole("textbox", { name: "Time" });
    expect(time).toHaveAttribute("inputmode", "numeric");
    const toggle = screen.getByRole("button", { name: "Time: from first crack" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    await user.type(time, "130{Enter}");
    expect(screen.getByRole("textbox", { name: "Time" })).toHaveValue("1:30");
    expect(screen.getByRole("button", { name: "Time: from first crack" })).toHaveAttribute("aria-pressed", "true");

    // Turning it off makes the same time a clock time.
    await user.click(screen.getByRole("button", { name: "Time: from first crack" }));
    await user.click(screen.getByRole("button", { name: "Save sheet" }));
    await waitFor(async () => {
      const size = (await roasters()).find((r) => r.name === "Kaleido M10")!.sizes.find((s) => s.grams === 1000)!;
      expect(size.rows?.map((row) => row.time)).toEqual([{ kind: "CLOCK", seconds: 90 }]);
    });
  });

  it("moves a step whose time changes to where the new time puts it", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    await screen.findByRole("heading", { level: 2, name: "1000 g" });
    for (const time of ["100", "200", "300"]) {
      await user.click(screen.getByRole("button", { name: "Add step" }));
      await user.type(screen.getByPlaceholderText("m:ss"), `${time}{Enter}`);
    }
    const times = () => screen.getAllByRole("textbox", { name: "Time" }).map((input) => (input as HTMLInputElement).value);
    expect(times()).toEqual(["1:00", "2:00", "3:00"]);
    const first = screen.getAllByRole("textbox", { name: "Time" })[0]!;
    await user.clear(first);
    await user.type(first, "250{Enter}");
    expect(times()).toEqual(["2:00", "2:50", "3:00"]);
  });

  it("saves an edited control when the field is left", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    const steps = await screen.findAllByRole("textbox", { name: "Step" });
    await user.clear(steps[1]!);
    await user.type(steps[1]!, "10");
    await user.tab();
    await waitFor(async () => {
      const air = (await roasters()).find((r) => r.name === "Kaleido M10")!.controls[1]!;
      expect(air).toMatchObject({ name: "Air", step: 10 });
    });
  });
});

it("confirms a custom list without interpreting a trailing comma as zero or saving twice", async () => {
  const user = userEvent.setup();
  renderApp("/roasters");
  const roller = (await screen.findAllByLabelText("Allowed values"))[2]!;
  const current = async () => (await roasters()).find(r => r.name === "Kaleido M10")!;
  const before = await current();
  await user.type(roller, "60, 70,");
  await user.click(screen.getByRole("button", { name: "Save, matches the roaster" }));
  await waitFor(async () => expect(await current()).toMatchObject({
    verified: true, configRevision: before.configRevision! + 1,
  }));
  expect((await current()).controls[2]!.allowed).toEqual([60, 70]);
});

it("saves trigger and target clocks in seconds and refuses incomplete edits", async () => {
  const user = userEvent.setup();
  renderApp("/roasters");
  await user.click(await screen.findByRole("button", { name: "Edit when each step starts" }));
  const add = screen.getByRole("button", { name: "Add step" });
  for (const [kind, label, text] of [
    ["CLOCK", "Time from charge", "2:15"], ["EVENT", "Time after event", "0:09"], ["FC", "Time after FC", "104"],
  ] as const) {
    await user.click(add);
    await user.selectOptions(screen.getAllByLabelText("When").at(-1)!, kind);
    const field = screen.getByLabelText(label + " · m:ss");
    await user.clear(field);
    await user.type(field, text);
  }
  for (const label of ["Heat %", "Air %", "Drum rpm"]) {
    await user.type(screen.getAllByLabelText(label)[0]!, "60");
  }
  const target = screen.getAllByLabelText("Target time · m:ss")[0]!;
  await user.type(target, "12");
  const save = screen.getByRole("button", { name: "Save sheet" });
  await user.click(save);
  expect(target).toHaveFocus();
  expect(screen.getByText("Use m:ss for times, for example 4:05.")).toBeInTheDocument();
  await user.type(target, "5");
  await user.click(save);
  await waitFor(async () => {
    const machine = (await roasters()).find(r => r.name === "Kaleido M10")!;
    expect(machine.sizes.find(s => s.grams === 1000)?.rows).toMatchObject([
      { time: { kind: "CLOCK", seconds: 135 }, targetSeconds: 85 },
      { time: { kind: "EVENT", offset: 9 } },
      { time: { kind: "FC", seconds: 64 } },
    ]);
  });
});
