import { describe, expect, it } from "vitest";
import { buildRunSheet, RUN_SHEET_RULES } from "./run-sheet";
import { planDefaults, resolvePlan } from "./roast-plan";
import { authoredStartingProfiles } from "../../../entities/roast/batch-profile";
import { M10_CONFIG } from "../../../entities/roast/machine";

const PROFILE = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 600,
)!;

/**
 * The run sheet's derivation.
 *
 * High tolerance + omni gives drying 5:00–5:20 and Maillard 3:05–3:25, so
 * first crack projects to 8:05–8:45 and the drop to 9:20–10:15. Every number
 * below follows from those, and is checkable by hand.
 */
const highOmni = resolvePlan(null, PROFILE)!;
const planned = resolvePlan(planDefaults(PROFILE, "STRONGER", "OMNI"), PROFILE)!;

type SheetInput = Parameters<typeof buildRunSheet>[0];

const sheet = (over: Partial<SheetInput> = {}) =>
  buildRunSheet({ plan: highOmni, lotName: "Kenya Kiambu AA", ...over });

const rowFor = (
  built: ReturnType<typeof buildRunSheet>,
  stage: string,
) => built.rows.find((row) => row.stage === stage);

describe("run sheet stages", () => {
  it("walks preheat to drop in seventeen stages", () => {
    const built = sheet();
    expect(built.rows).toHaveLength(17);
    expect(built.rows[0]?.stage).toBe("Preheat");
    expect(built.rows.at(-1)?.stage).toBe("Drop");
  });

  it("takes the drying window straight off the plan", () => {
    expect(rowFor(sheet(), "Dry end")?.eta).toBe("~5:15–5:35");
  });

  it("projects first crack as drying + Maillard", () => {
    expect(rowFor(sheet(), "First crack")?.eta).toBe("~8:20–9:00");
  });

  it("projects the drop as first crack + development", () => {
    // 8:20 + 1:15 = 9:35, 9:00 + 1:30 = 10:30.
    expect(rowFor(sheet(), "Drop")?.eta).toBe("~9:35–10:30");
  });

  it("gates dry end on a bead temperature, not a clock", () => {
    // The rate half is gone: "RoR 6-7" was an invented target that contradicted
    // this file's own temperatures. The bead reading is the cue.
    expect(rowFor(sheet(), "Dry end")?.condition).toBe("BT ~165°");
  });

  it("gives a starting heat, air and drum for every stage", () => {
    const built = sheet();
    expect(rowFor(built, "Charge")).toMatchObject({
      heat: "40",
      air: "10",
      drum: "80",
    });
    expect(rowFor(built, "Drop")).toMatchObject({
      heat: "0",
      air: "100",
      drum: "80",
    });
    // The drum never moves.
    expect(built.rows.every((row) => row.drum === "80")).toBe(true);
  });

  it("carries the cue that the whole document exists for", () => {
    expect(sheet().cue).toBe(
      "Change controls when the condition arrives, not when the clock does.",
    );
  });

  it("lists the six while-roasting rules", () => {
    expect(sheet().rules).toHaveLength(6);
    expect(sheet().rules[0]).toContain("hold heat, don't chase it with air");
  });
});

describe("bead temperatures", () => {
  it("asks for a first crack reading when the lot has never logged one", () => {
    const built = sheet();
    expect(rowFor(built, "First crack")?.condition).toBe(
      "log it — becomes this lot's number",
    );
    expect(rowFor(built, "FC + 0:20")?.condition).toBe("after first crack");
    // The drop falls back to the goal's ΔBT rather than a bare number.
    expect(rowFor(built, "Drop")?.condition).toBe("FC + 6–7°");
  });

  it("uses the lot's last logged bead temps when it has them", () => {
    const built = sheet({
      lastLoggedBeadTemps: { firstCrackTempC: 196, dropTempC: 201 },
    });
    expect(rowFor(built, "First crack")?.condition).toBe("BT 196°");
    expect(rowFor(built, "FC + 0:20")?.condition).toBe("BT ~198°");
    expect(rowFor(built, "Drop")?.condition).toBe("BT 201°");
  });
});

describe("a reference roast", () => {
  const reference = {
    batch: "10",
    lotName: "Kenya Kiambu AA",
    turningPointSeconds: 66,
    dryEndSeconds: 306,
    firstCrackSeconds: 511,
    dropSeconds: 583,
    chargeTempC: 214,
    firstCrackTempC: 196,
    dropTempC: 201,
  };

  it("collapses every window to that roast's actuals", () => {
    const built = sheet({ reference });
    // Batch 10 dried at 5:06, cracked at 8:31, dropped at 9:43.
    expect(rowFor(built, "Dry end")?.eta).toBe("~5:06");
    expect(rowFor(built, "First crack")?.eta).toBe("~8:31");
    expect(rowFor(built, "Drop")?.eta).toBe("~9:43");
  });

  it("takes charge and bead temps from it too", () => {
    const built = sheet({ reference });
    expect(rowFor(built, "Charge")?.condition).toBe("BT 214°");
    expect(rowFor(built, "First crack")?.condition).toBe("BT 196°");
  });

  it("uses its turning point rather than the generic guess", () => {
    expect(rowFor(sheet({ reference }), "Turning point")?.eta).toBe("~1:06");
    expect(rowFor(sheet(), "Turning point")?.eta).toBe("~0:50–1:00");
  });

  it("says which roast the guides came from, in brass", () => {
    const built = sheet({ reference });
    expect(built.derivation).toBe(
      "Time and BT guides from batch 10 · Kenya Kiambu AA",
    );
    expect(built.derivationToneClass).toBe("text-brass");
  });
});

describe("provenance", () => {
  it("flags a sheet built with no saved plan", () => {
    const built = sheet();
    expect(built.derivation).toContain("no plan saved");
    // Amber, not muted — the times are defaults, not decisions.
    expect(built.derivationToneClass).toBe("text-status-resting");
  });

  it("reads as plan-derived once a plan is saved", () => {
    const built = sheet({ plan: planned });
    expect(built.derivation).toBe("Derived from the plan");
    expect(built.derivationToneClass).toBe("text-muted");
  });

  it("names the batch when it has one", () => {
    expect(sheet({ batch: "07" }).subtitle).toBe(
      "Batch 07 · Standard charge · omni",
    );
    expect(sheet().subtitle).toBe("Standard charge · omni");
  });

  it("falls back to Untitled lot", () => {
    expect(sheet({ lotName: "" }).lotName).toBe("Untitled lot");
  });
});

describe("rate of rise is a cue, not a target", () => {
  it("gates stages on bead temperature, never on a rate-of-rise number", () => {
    // 165 to 193 across a 3:05-3:25 Maillard averages 8.6 degrees a minute, so
    // the old "RoR 6-7 at dry end" contradicted this file's own temperatures.
    for (const row of sheet().rows) expect(row.condition).not.toMatch(/RoR\s*[\d.]/);
  });

  it("keeps rate of rise in the rules as something to watch", () => {
    const rules = RUN_SHEET_RULES.join(" ");
    expect(rules).toMatch(/flattening|accelerating/i);
    expect(rules).not.toMatch(/RoR (under|over) \d/);
  });
});
