import { describe, expect, it } from "vitest";
import type { LotProfile, RunSheetRow } from "../../../shared/api/contracts";
import { altitudeText, dropTime, lotLine, planSourceLine, plannedLine, savedProfiles } from "./lot-page";

const row = (stage: string, time: RunSheetRow["time"]): RunSheetRow => ({ id: stage, time, stage, watchFor: "", settings: {} });

describe("lot page", () => {
  it("lists name, process and crop", () => {
    expect(lotLine({ name: "Rwanda Inzovu Peaberry", process: "Washed", cropYear: "2025/26" })).toBe("Rwanda Inzovu Peaberry · Washed · 2025/26 crop");
    expect(lotLine({ name: "Sample", process: null, cropYear: null })).toBe("Sample");
  });

  it("writes altitude as a range or one end", () => {
    expect(altitudeText(1700, 1900)).toBe("1700–1900 m");
    expect(altitudeText(null, 1900)).toBe("1900 m");
    expect(altitudeText(null, null)).toBeNull();
  });

  it("shows only the profiles saved from roasts, largest batch first", () => {
    const profile = (grams: number) => ({ roasterId: "r", grams }) as LotProfile;
    expect(savedProfiles([profile(800), profile(1200)]).map((p) => p.grams)).toEqual([1200, 800]);
    expect(savedProfiles([])).toEqual([]);
  });

  it("describes the plan from its charge and drop row", () => {
    const rows = [row("Charge", { kind: "CLOCK", seconds: 0 }), row("Drop", { kind: "FC", seconds: 80 })];
    expect(dropTime(rows)).toBe("FC+1:20");
    expect(plannedLine({ chargeC: 214, rows })).toBe("Charge BT 214 °C · target drop FC+1:20");
    expect(plannedLine({ chargeC: 214, rows: [] })).toBe("Charge BT 214 °C");
    expect(planSourceLine({ grams: 1000, sourceKind: "PROFILE" })).toBe("1000 G · FROM SAVED PROFILE");
    expect(planSourceLine({ grams: 1000, sourceKind: "ROAST" }, "R-004")).toBe("1000 G · FROM R-004");
    expect(planSourceLine({ grams: 1000, sourceKind: "ROAST" })).toBe("1000 G · FROM AN EARLIER ROAST");
  });
});
