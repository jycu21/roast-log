import { describe, expect, it } from "vitest";
import { parseClock } from "../../../entities/measurement";
import {
  comparisonStrip,
  deltaBtC,
  dryDeltaSeconds,
  DRY_TOLERANCE_SECONDS,
} from "./comparison-strip";
import { planDefaults, resolvePlan } from "./roast-plan";
import { authoredStartingProfiles } from "../../../entities/roast/batch-profile";
import { M10_CONFIG } from "../../../entities/roast/machine";

/** Every seeded roast is the M10 at 600 g. */
const PROFILE = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 600,
)!;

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

/** Neither batch has a saved plan, so both fall back to the profile's own. */
const profileDefault = resolvePlan(null, PROFILE)!;

describe("plan resolution", () => {
  it("takes every number from the profile, with the goal as offsets", () => {
    const plan = planDefaults(PROFILE, "STRONGER", "OMNI");
    // The profile owns charge and drying. Charge is ONE number per bias, not a
    // window — widening it here would invent a tolerance nobody set.
    expect(plan.chargeTempC).toEqual({ low: "213", high: "213" });
    expect(plan.drying).toEqual({ low: "5:15", high: "5:35" });
    // Omni is the zero point, so its offsets change nothing.
    expect(plan.maillard).toEqual({ low: "3:05", high: "3:25" });
    expect(plan.development).toEqual({ low: "1:15", high: "1:30" });
    expect(plan.deltaBtC).toEqual({ low: "6", high: "7" });
  });

  it("resolves the same bias to that profile's own charge target", () => {
    expect(planDefaults(PROFILE, "GENTLER").chargeTempC.low).toBe("209");
    expect(planDefaults(PROFILE, "STANDARD").chargeTempC.low).toBe("211");
    expect(planDefaults(PROFILE, "STRONGER").chargeTempC.low).toBe("213");
  });

  it("offsets each bound separately when the goal is not omni", () => {
    // Clarity development is -10 on the low bound and -15 on the high.
    expect(planDefaults(PROFILE, "STANDARD", "CLARITY").development)
      .toEqual({ low: "1:05", high: "1:15" });
  });

  it("has NO targets when there is neither a plan nor a profile", () => {
    // The honest answer. Borrowing numbers from a classification is what this
    // whole change removed.
    expect(resolvePlan(null, null)).toBeNull();
  });

  it("derives the first crack window as drying + Maillard", () => {
    expect(profileDefault.firstCrackProjected).toEqual({
      low: "8:20",
      high: "9:00",
    });
  });

  it("moves the derived window when a phase is edited", () => {
    const edited = resolvePlan(
      { ...planDefaults(PROFILE, "STRONGER"), maillard: { low: "3:30", high: "3:30" } },
      PROFILE,
    )!;
    expect(edited.firstCrackProjected).toEqual({ low: "8:45", high: "9:05" });
  });

  it("marks an unplanned roast as running on profile defaults", () => {
    expect(profileDefault.saved).toBe(false);
    expect(resolvePlan(planDefaults(PROFILE, "GENTLER"), PROFILE)!.saved).toBe(true);
  });

  it("keeps a saved plan's own charge bias, whatever the profile now holds", () => {
    // A snapshot: calibrating the profile later must not rewrite what was
    // planned, and the bias it recorded is part of that.
    const plan = resolvePlan(planDefaults(PROFILE, "STRONGER"), PROFILE)!;
    expect(plan.chargeBias).toBe("STRONGER");
    expect(plan.chargeTempC).toEqual({ low: "213", high: "213" });
  });
});

describe("drying delta", () => {
  it("measures against the midpoint, not a bound", () => {
    // The profile's drying window is 5:15–5:35, midpoint 5:25. Batch 10 dried
    // at 5:06, so it now reads EARLY where the old HIGH-tolerance window made
    // it look on target — the window moved, not the roast.
    expect(dryDeltaSeconds(BATCH_10.dryEndSeconds, profileDefault)).toBe(-19);
  });

  it("puts batch 09 INSIDE the window now the profile owns it", () => {
    // It used to read +42 s against the HIGH-tolerance window of 5:00–5:20.
    // The profile's window is 5:15–5:35, so the same roast is +27 s and within
    // tolerance. The roast did not change; what it is judged against did.
    expect(dryDeltaSeconds(BATCH_09.dryEndSeconds, profileDefault)).toBe(27);
  });

  it("still flags a dry end past the ±30 s threshold", () => {
    // 6:10 against a 5:25 midpoint is +45 s.
    const delta = dryDeltaSeconds(clock("6:10"), profileDefault);
    expect(delta).toBe(45);
    expect(Math.abs(delta ?? 0)).toBeGreaterThan(DRY_TOLERANCE_SECONDS);
  });

  it("is null when no dry end was logged", () => {
    expect(dryDeltaSeconds(null, profileDefault)).toBeNull();
    expect(dryDeltaSeconds(0, profileDefault)).toBeNull();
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
    const strip = comparisonStrip(BATCH_10, profileDefault);
    const [drying, firstCrack] = strip.cells;

    expect(drying).toMatchObject({
      label: "Drying Δ",
      value: "−19 s",
      sub: "within expected",
      tone: "good",
    });
    expect(firstCrack).toMatchObject({
      label: "First crack",
      value: "8:31",
      sub: "within 8:20–9:00",
      tone: "good",
    });
  });

  it("flags batch 09 on first crack and ΔBT, but no longer on drying", () => {
    const strip = comparisonStrip(BATCH_09, profileDefault);
    expect(strip.cells.map((cell) => cell.tone)).toEqual([
      // Drying is now within the profile's own window — see the note above.
      "good",
      "flag",
      "flag",
      // Weight loss is the cross-check and is never flagged.
      "neutral",
    ]);
    expect(strip.cells[0]?.value).toBe("+27 s");
    expect(strip.cells[1]?.sub).toBe("outside 8:20–9:00");
  });

  it("flags a ΔBT below the goal's expected range", () => {
    // Batch 10 rose 5°C against an omni target of 6–7.
    const strip = comparisonStrip(BATCH_10, profileDefault);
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
      profileDefault,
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
    expect(comparisonStrip(BATCH_10, profileDefault).hint).toBe(
      "Standard charge · omni · profile default",
    );
    expect(
      comparisonStrip(BATCH_10, resolvePlan(planDefaults(PROFILE, "STRONGER"), PROFILE)).hint,
    ).toBe("Stronger charge · omni · planned");

    // With neither a plan nor a profile the strip still renders the roast's
    // real measurements, and says plainly that it has nothing to score them
    // against rather than borrowing targets.
    const untargeted = comparisonStrip(BATCH_10, null);
    expect(untargeted.hint).toMatch(/nothing to compare against/i);
    expect(untargeted.cells.every((c) => c.tone !== "good" && c.tone !== "flag")).toBe(true);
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
      profileDefault,
    );
    expect(strip.cells.map((cell) => cell.value)).toEqual(["—", "—", "—", "—"]);
    expect(strip.cells[0]?.sub).toBe("no dry end logged");
    expect(strip.cells[1]?.sub).toBe("not logged");
  });

  it("surfaces the stalled flag that switches the advisor variant", () => {
    expect(comparisonStrip(BATCH_09, profileDefault).stalled).toBe(true);
    expect(comparisonStrip(BATCH_10, profileDefault).stalled).toBe(false);
  });
});
