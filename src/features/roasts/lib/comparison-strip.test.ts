import { describe, expect, it } from "vitest";
import { parseClock } from "../../../entities/measurement";
import {
  comparisonStrip,
  deltaBtC,
  dryDeltaSeconds,
  DRY_TOLERANCE_SECONDS,
} from "./comparison-strip";
import { planDefaults, resolvePlan } from "./roast-plan";

/**
 * Values are the design canvas's own seeded batches, so every expectation
 * below is checkable by hand against the roast log. Share this file with the
 * API's tests when the resolvers land — same reasoning as
 * roast-metrics.fixtures.ts.
 *
 * Batch 10 (Kenya Kiambu AA, filed High) is the good case; batch 09 (Guatemala
 * Huehue, also filed High) is the standing miss that drives the worklist's
 * re-check panel.
 */
const clock = (value: string): number => {
  const seconds = parseClock(value);
  if (seconds === undefined) throw new Error(`bad fixture clock: ${value}`);
  return seconds;
};

const BATCH_10 = {
  dryEndSeconds: clock("5:06"),
  firstCrackSeconds: clock("8:31"),
  firstCrackTempC: 196,
  dropTempC: 201,
  greenInGrams: 600,
  roastedOutGrams: 512,
  execution: "CLEAN" as const,
};

const BATCH_09 = {
  dryEndSeconds: clock("5:52"),
  firstCrackSeconds: clock("9:12"),
  firstCrackTempC: 193,
  dropTempC: 197,
  greenInGrams: 600,
  roastedOutGrams: 512,
  execution: "STALLED" as const,
};

/** Both lots are filed High; neither batch has a saved plan. */
const highDefault = resolvePlan(null, "HIGH");

describe("plan resolution", () => {
  it("splits defaults between tolerance and cup goal", () => {
    const plan = planDefaults("HIGH", "OMNI");
    // Tolerance owns charge and drying.
    expect(plan.chargeTempC).toEqual({ low: "212", high: "214" });
    expect(plan.drying).toEqual({ low: "5:00", high: "5:20" });
    // The goal owns the rest.
    expect(plan.maillard).toEqual({ low: "3:05", high: "3:25" });
    expect(plan.development).toEqual({ low: "1:15", high: "1:30" });
    expect(plan.deltaBtC).toEqual({ low: "6", high: "7" });
  });

  it("derives the first crack window as drying + Maillard", () => {
    expect(highDefault.firstCrackProjected).toEqual({
      low: "8:05",
      high: "8:45",
    });
  });

  it("moves the derived window when a phase is edited", () => {
    const edited = resolvePlan(
      { ...planDefaults("HIGH"), maillard: { low: "3:30", high: "3:30" } },
      "HIGH",
    );
    expect(edited.firstCrackProjected).toEqual({ low: "8:30", high: "8:50" });
  });

  it("marks an unplanned roast as running on lot defaults", () => {
    expect(highDefault.saved).toBe(false);
    expect(resolvePlan(planDefaults("LOW"), "HIGH").saved).toBe(true);
  });

  it("keeps a saved plan's own tolerance when the lot is re-filed", () => {
    // The lot now says LOW, but the plan was captured while it said HIGH.
    const plan = resolvePlan(planDefaults("HIGH"), "LOW");
    expect(plan.heatTolerance).toBe("HIGH");
    expect(plan.drying).toEqual({ low: "5:00", high: "5:20" });
  });
});

describe("drying delta", () => {
  it("measures against the midpoint, not a bound", () => {
    // Drying target 5:00–5:20, midpoint 5:10. Batch 10 dried at 5:06.
    expect(dryDeltaSeconds(BATCH_10.dryEndSeconds, highDefault)).toBe(-4);
  });

  it("flags batch 09 past the ±30 s threshold", () => {
    const delta = dryDeltaSeconds(BATCH_09.dryEndSeconds, highDefault);
    expect(delta).toBe(42);
    expect(Math.abs(delta ?? 0)).toBeGreaterThan(DRY_TOLERANCE_SECONDS);
  });

  it("is null when no dry end was logged", () => {
    expect(dryDeltaSeconds(null, highDefault)).toBeNull();
    expect(dryDeltaSeconds(0, highDefault)).toBeNull();
  });
});

describe("ΔBT", () => {
  it("is the plain difference between bead temperatures, not a rate", () => {
    expect(deltaBtC(196, 201)).toBe(5);
    expect(deltaBtC(193, 197)).toBe(4);
  });

  it("is undefined when either temperature is missing", () => {
    expect(deltaBtC(null, 201)).toBeUndefined();
    expect(deltaBtC(196, undefined)).toBeUndefined();
  });
});

describe("comparison strip", () => {
  it("reads batch 10 as on-target drying inside the first crack window", () => {
    const strip = comparisonStrip(BATCH_10, highDefault);
    const [drying, firstCrack] = strip.cells;

    expect(drying).toMatchObject({
      label: "Drying Δ",
      value: "−4 s",
      sub: "within expected",
      tone: "good",
    });
    expect(firstCrack).toMatchObject({
      label: "First crack",
      value: "8:31",
      sub: "within 8:05–8:45",
      tone: "good",
    });
  });

  it("flags batch 09 on drying, first crack and ΔBT", () => {
    const strip = comparisonStrip(BATCH_09, highDefault);
    expect(strip.cells.map((cell) => cell.tone)).toEqual([
      "flag",
      "flag",
      "flag",
      // Weight loss is the cross-check and is never flagged.
      "neutral",
    ]);
    expect(strip.cells[0]?.value).toBe("+42 s");
    expect(strip.cells[1]?.sub).toBe("outside 8:05–8:45");
  });

  it("flags a ΔBT below the goal's expected range", () => {
    // Batch 10 rose 5°C against an omni target of 6–7.
    const strip = comparisonStrip(BATCH_10, highDefault);
    expect(strip.cells[2]).toMatchObject({
      label: "ΔBT",
      value: "+5°",
      sub: "expected +6–7°C",
      tone: "flag",
    });
  });

  it("never flags weight loss, however far off it is", () => {
    const strip = comparisonStrip(
      { ...BATCH_10, roastedOutGrams: 400 },
      highDefault,
    );
    const loss = strip.cells[3];
    expect(loss).toMatchObject({
      label: "Weight loss",
      value: "33.3%",
      sub: "cross-check",
      tone: "neutral",
      subTone: "muted",
    });
  });

  it("says whether the targets were planned or came from the lot", () => {
    expect(comparisonStrip(BATCH_10, highDefault).hint).toBe(
      "High heat tolerance · omni · lot default",
    );
    expect(
      comparisonStrip(BATCH_10, resolvePlan(planDefaults("HIGH"), "HIGH")).hint,
    ).toBe("High heat tolerance · omni · planned");
  });

  it("mutes every cell on a roast with nothing logged", () => {
    const strip = comparisonStrip(
      {
        dryEndSeconds: null,
        firstCrackSeconds: null,
        firstCrackTempC: null,
        dropTempC: null,
        greenInGrams: null,
        roastedOutGrams: null,
        execution: "CLEAN",
      },
      highDefault,
    );
    expect(strip.cells.map((cell) => cell.value)).toEqual(["—", "—", "—", "—"]);
    expect(strip.cells[0]?.sub).toBe("no dry end logged");
    expect(strip.cells[1]?.sub).toBe("not logged");
  });

  it("surfaces the stalled flag that switches the advisor variant", () => {
    expect(comparisonStrip(BATCH_09, highDefault).stalled).toBe(true);
    expect(comparisonStrip(BATCH_10, highDefault).stalled).toBe(false);
  });
});
