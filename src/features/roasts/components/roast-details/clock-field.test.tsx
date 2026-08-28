import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";
import { resetDb } from "../../../../test/db";
import { parseClock } from "../../../../entities/measurement";

/**
 * Typing a roast time in the edit form.
 *
 * Through the real form rather than against the mask directly, because the
 * thing that used to break was the ROUND TRIP: the box re-read its own rendered
 * value on every keystroke, and a value that did not survive that drifted as
 * you typed.
 */
beforeEach(() => resetDb());

const openEditForm = async () => {
  const user = userEvent.setup();
  renderApp("/roasts/roast-01/edit");
  await screen.findByText("Roast details");
  return user;
};

/**
 * The label wraps the input AND its unit suffix, so the accessible name is
 * "Dry end min" rather than "Dry end".
 *
 * Anchored at BOTH ends and carrying the unit, because the temperature rows sit
 * beside the clock rows and share their prefixes — "Dry end" alone also matches
 * "Dry end temp", and "Drop" also matches "Drop temp". The two spans abut with
 * no whitespace, so the name really is "Dropmin".
 */
const field = (label: string) =>
  screen.getByRole("textbox", {
    name: new RegExp(`^${label}min$`),
  }) as HTMLInputElement;

describe("typing a time", () => {
  it("renders digits as m:ss, minutes first", async () => {
    const user = await openEditForm();
    const box = field("First crack");
    await user.clear(box);
    await user.type(box, "452");
    expect(box.value).toBe("4:52");
  });

  it("shows the shape from the very first digit", async () => {
    const user = await openEditForm();
    const box = field("First crack");
    await user.clear(box);

    await user.type(box, "4");
    expect(box.value).toBe("4:00");
    await user.type(box, "5");
    expect(box.value).toBe("4:50");
    await user.type(box, "2");
    expect(box.value).toBe("4:52");
  });

  it("reads 105 as one minute five", async () => {
    const user = await openEditForm();
    const box = field("Turning point");
    await user.clear(box);
    await user.type(box, "105");
    expect(box.value).toBe("1:05");
  });

  it("takes four digits as two-digit minutes", async () => {
    const user = await openEditForm();
    const box = field("Drop");
    await user.clear(box);
    await user.type(box, "1015");
    expect(box.value).toBe("10:15");
  });

  it("never lets the user type a colon into a mess", async () => {
    const user = await openEditForm();
    const box = field("Dry end");
    await user.clear(box);
    // Someone who types the colon out of habit gets the same result.
    await user.type(box, "4:52");
    expect(box.value).toBe("4:52");
  });

  it("ignores letters entirely", async () => {
    const user = await openEditForm();
    const box = field("Dry end");
    await user.clear(box);
    await user.type(box, "abc");
    expect(box.value).toBe("");
  });
});

describe("deleting", () => {
  it("takes 1:05 back to 1:00", async () => {
    const user = await openEditForm();
    const box = field("Turning point");
    await user.clear(box);
    await user.type(box, "105");
    expect(box.value).toBe("1:05");

    await user.type(box, "{backspace}");
    expect(box.value).toBe("1:00");
  });

  /**
   * The caret trap. `100`, `10` and `1` all render "1:00", so a naive mask
   * would appear to ignore two backspaces in a row and then never clear.
   */
  it("always moves the display, and clears", async () => {
    const user = await openEditForm();
    const box = field("Turning point");
    await user.clear(box);
    await user.type(box, "105");

    await user.type(box, "{backspace}");
    expect(box.value).toBe("1:00");
    await user.type(box, "{backspace}");
    expect(box.value).toBe("");
  });
});

describe("what reaches the record", () => {
  it("stops the silent null that typing 452 used to produce", async () => {
    const user = await openEditForm();
    const box = field("First crack");
    await user.clear(box);
    await user.type(box, "452");

    // Before the mask, `parseClock("452")` was undefined and the roast saved a
    // null first crack with nothing said about it. The box now always holds a
    // value the parser accepts, so the save carries a real number.
    expect(box.value).toBe("4:52");
    expect(parseClock(box.value)).toBe(292);
  });

  it("leaves a field the operator never touched empty", async () => {
    const user = await openEditForm();
    const box = field("Dry end");
    await user.clear(box);
    // Empty means NOT RECORDED. Rendering 0:00 would claim a measurement.
    expect(box.value).toBe("");
  });
});
