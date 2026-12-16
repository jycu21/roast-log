import { describe, expect, it } from "vitest";
import type { Observation, RunSheetRow } from "../../src/shared/api/contracts";
import { checkReview } from "./review";

const step = (id: string, c: number, heat: number | null): RunSheetRow => ({
  id, time: { kind: "BT", probe: "BT", c }, stage: "", watchFor: "", settings: { heat },
});
const table = [step("charge", 1, 75), step("160", 160, 65), step("drop", 207, null)];
const asRoasted = (rows: RunSheetRow[]) => rows.map(row => ({ ...row, why: "" }));
const lower = asRoasted(table.map(row => row.id === "160" ? { ...row, settings: { heat: 60 } } : row));
const heatAt160 = (value: number): Observation => ({ stepId: "160", controlId: "heat", value, btC: null, seconds: null, state: "CONFIRMED" });
const check = (mode: "FOLLOWED" | "CHANGED" | "PARTIAL" | "UNKNOWN", rows = asRoasted([]), observations: Observation[] = [], linked = true) =>
  checkReview({ mode, linked, sourceRows: table, rows, observations });

describe("checkReview", () => {
  it("fills the rows from the table when followed, and refuses a change or a different reading", () => {
    expect(check("FOLLOWED")).toEqual({ rows: asRoasted(table) });
    expect(check("FOLLOWED", lower)).toEqual({ error: "Review the recorded changes before confirming the plan." });
    expect(check("FOLLOWED", [], [heatAt160(60)])).toEqual({ error: "Confirm the remaining instructions using Followed with changes." });
  });

  it("keeps edited rows when changed, and needs a real change", () => {
    expect(check("CHANGED", lower)).toEqual({ rows: lower });
    expect(check("CHANGED", asRoasted(table))).toEqual({ error: "Record the changed settings or select partial coverage." });
    expect(check("CHANGED", [], [heatAt160(60)])).toEqual({ rows: [] });
    expect(check("CHANGED", lower, [heatAt160(55)])).toEqual({ error: "Check the conflicting observation and edited setting." });
  });

  it("claims followed or changed only for the roast's own table", () => {
    expect(check("FOLLOWED", [], [], false)).toEqual({ error: "Confirm only the linked plan." });
    expect(check("CHANGED", lower, [], false)).toEqual({ error: "Confirm only the linked plan." });
  });

  it("keeps whatever was entered when partial or unknown, but only against steps on the table", () => {
    expect(check("PARTIAL", lower, [], false)).toEqual({ rows: lower });
    expect(check("UNKNOWN")).toEqual({ rows: [] });
    expect(check("UNKNOWN", [], [{ ...heatAt160(60), stepId: "gone" }])).toEqual({ error: "Choose an instruction on the saved sheet." });
  });
});
