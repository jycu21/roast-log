import { describe, expect, it } from "vitest";
import type { RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { addStep, changedSteps, changedValue, followedClaim, removeStep, saveLabel, saveStep, valuesAt } from "./record-table";

const controls: RoasterControl[] = ["heat", "air"].map(id => ({ id, name: id, unit: "%", min: 0, max: 100, step: 5 }));
const table: RunSheetRow[] = [
  { id: "charge", time: { kind: "CHARGE" }, stage: "", watchFor: "", settings: { heat: 75, air: 30 } },
  { id: "160", time: { kind: "BT", probe: "BT", c: 160 }, stage: "", watchFor: "", settings: { heat: 65, air: null } },
  { id: "198", time: { kind: "BT", probe: "BT", c: 198 }, stage: "", watchFor: "", settings: { heat: null, air: 100 } },
  { id: "drop", time: { kind: "BT", probe: "BT", c: 207 }, stage: "", watchFor: "", milestone: "DROP", settings: {} },
];
const values = (rows: RunSheetRow[], id: string) => valuesAt(rows, rows.findIndex(r => r.id === id), controls);

describe("record table", () => {
  it("shows the settings in force at a step, and counts a changed step once", () => {
    expect(values(table, "198")).toEqual({ bt: 198, settings: { heat: 65, air: 100 } });
    const edited = saveStep(table, table, "160", { bt: 160, settings: { heat: 60, air: 40 } }, controls);
    expect(changedSteps(table, edited)).toEqual(new Set(["160"]));
    expect(changedValue(table, edited[1]!, "heat")).toBe(true);
    expect(changedValue(table, edited[1]!, "bt")).toBe(false);
    expect(saveLabel("R-014", changedSteps(table, edited).size)).toBe("Save R-014 · 1 change");
  });

  it("leaves no change when a value is typed back to the table, held values included", () => {
    const once = saveStep(table, table, "198", { bt: 198, settings: { heat: 55, air: 100 } }, controls);
    const back = saveStep(table, once, "198", { bt: 198, settings: { heat: 65, air: 100 } }, controls);
    expect(back).toEqual(table);
    expect(followedClaim(table, back)).toEqual({ followed: "TABLE" });
    expect(saveLabel("R-014", 0)).toBe("Save R-014");
  });

  it("moves a step whose BT changed into BT order, before the drop", () => {
    const moved = saveStep(table, table, "160", { bt: 200, settings: values(table, "160").settings }, controls);
    expect(moved.map(r => r.id)).toEqual(["charge", "198", "160", "drop"]);
  });

  it("adds an extra step 2 °C above the last BT step, holding every setting, and removes it", () => {
    const { rows, id } = addStep(table, "BT");
    expect(id).toBe("extra-1");
    expect(rows.map(r => r.id)).toEqual(["charge", "160", "198", "extra-1", "drop"]);
    expect(values(rows, id)).toEqual({ bt: 200, settings: { heat: 65, air: 100 } });
    expect(changedSteps(table, rows).size).toBe(1);
    const set = saveStep(table, rows, id, { bt: 200, settings: { heat: 65, air: 90 } }, controls);
    expect(set.find(r => r.id === id)!.settings).toEqual({ heat: null, air: 90 });
    expect(removeStep(set, id)).toEqual(table);
  });

  it("sends the edited table only when something changed", () => {
    const edited = saveStep(table, table, "160", { bt: 160, settings: { heat: 60, air: 30 } }, controls);
    const claim = followedClaim(table, edited);
    expect(claim.followed).toBe("CHANGED");
    expect(claim.rows![1]).toMatchObject({ id: "160", settings: { heat: 60, air: null }, why: "" });
  });
});
