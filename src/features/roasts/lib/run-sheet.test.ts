import { describe, expect, it } from "vitest";
import { buildRunSheet, RUN_SHEET_RULES } from "./run-sheet";
import { planDefaults, resolvePlan } from "./roast-plan";
import { authoredStartingProfiles } from "../../../entities/roast/batch-profile";
import { M10_CONFIG } from "../../../entities/roast/machine";
import { CUP_GOAL_OFFSETS } from "../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { resolvePlan as resolveMachinePlan } from "../../../entities/roast/resolve-plan";

const PROFILE = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 600,
)!;

/**
 * The run sheet as a PROJECTION of a resolved plan.
 *
 * The 600 g profile + omni gives drying 5:15–5:35 and Maillard 3:05–3:25, so
 * first crack projects to 8:20–9:00. Those are the plan's own windows and they
 * appear in `expectedPhases` — NOT as a per-step timetable, which is the thing
 * this file used to fabricate.
 */
const highOmni = resolvePlan(null, PROFILE)!;
const planned = resolvePlan(planDefaults(PROFILE, "STRONGER", "OMNI"), PROFILE)!;

type SheetInput = Parameters<typeof buildRunSheet>[0];

const MACHINE_PLAN = resolveMachinePlan({
  machine: M10_CONFIG,
  profile: PROFILE,
  chargeBias: "STANDARD",
  earlyEnergyBias: "STANDARD",
  cupGoal: CUP_GOAL_OFFSETS.OMNI,
  heuristic: GENERIC_V1,
});

const sheet = (over: Partial<SheetInput> = {}) =>
  buildRunSheet({
    plan: highOmni,
    machine: M10_CONFIG,
    sequence: MACHINE_PLAN.resolvedSequence,
    cues: MACHINE_PLAN.resolvedCues,
    lotName: "Kenya Kiambu AA",
    ...over,
  });

const rowFor = (built: ReturnType<typeof buildRunSheet>, stage: string) =>
  built.rows.find((row) => row.stage === stage);

const phaseFor = (built: ReturnType<typeof buildRunSheet>, label: string) =>
  built.expectedPhases.find((phase) => phase.label === label);

describe("run sheet stages", () => {
  it("walks preheat to drop in seventeen stages", () => {
    const built = sheet();
    expect(built.rows).toHaveLength(17);
    expect(built.rows[0]?.stage).toBe("Preheat");
    expect(built.rows.at(-1)?.stage).toBe("Drop");
  });

  it("gives a setting for each of the MACHINE's channels at every stage", () => {
    const built = sheet();
    expect(built.columns.map((c) => c.label)).toEqual(["Heat", "Air", "Drum"]);

    expect(rowFor(built, "Charge")?.cells).toEqual([
      { channelId: "heater", text: "40" },
      { channelId: "airflow", text: "10" },
      { channelId: "drum", text: "80 RPM" },
    ]);
    expect(rowFor(built, "Drop")?.cells).toEqual([
      { channelId: "heater", text: "0" },
      { channelId: "airflow", text: "100" },
      { channelId: "drum", text: "80 RPM" },
    ]);

    // Preheat sets no heater value. The column stays, and "leave it alone" is
    // a dash rather than a zero — the Drop step's real 0 must not look alike.
    expect(rowFor(built, "Preheat")?.cells[0]).toEqual({
      channelId: "heater",
      text: "—",
    });

    // The drum never moves, and it prints in RPM rather than as a percentage.
    expect(built.rows.every((row) => row.cells[2]?.text === "80 RPM")).toBe(true);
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

/**
 * The regression this whole rewrite exists to prevent.
 *
 * Every one of these assertions failed before, and each records a different
 * way the sheet used to invent a schedule out of a semantic trigger.
 */
describe("no fabricated clock schedule", () => {
  it("gives no row an ETA of any kind", () => {
    for (const row of sheet().rows)
      expect(row).not.toHaveProperty("eta");
  });

  it("never prints a clock time as a step's condition", () => {
    // A cue is a temperature or an offset from an event. An absolute m:ss in
    // this column is the interpolation coming back.
    for (const row of sheet().rows)
      expect(row.condition).not.toMatch(/^~?\d+:\d{2}/);
  });

  it("keeps the plan's real windows as phases, not as steps", () => {
    const built = sheet();
    expect(phaseFor(built, "Drying")?.window).toBe("5:15–5:35");
    expect(phaseFor(built, "Maillard")?.window).toBe("3:05–3:25");
    expect(phaseFor(built, "First crack")?.window).toBe("8:20–9:00");
    // Six windows, and not one of them is attached to a step.
    expect(built.expectedPhases).toHaveLength(6);
  });
});

describe("semantic cues", () => {
  it("gates dry end on a bead temperature, not a clock", () => {
    expect(rowFor(sheet(), "Dry end")?.condition).toBe("at dry end");
  });

  it("says what a phase fraction actually means", () => {
    // MAILLARD 0.45 is 45% through the configured dry-end→FC SENSOR span, not
    // 45% of Maillard's elapsed time. The wording has to survive that.
    const mid = rowFor(sheet(), "Mid Maillard")?.condition;
    expect(mid).toMatch(/45% through Maillard range/);
    expect(mid).toMatch(/~\d+°/);
  });

  it("rounds a derived temperature to whole degrees", () => {
    // 165 + 0.45 × (193 − 165) = 177.6. Printing the decimal would make two
    // guessed baselines look like a reading.
    const mid = rowFor(sheet(), "Mid Maillard")?.condition ?? "";
    expect(mid).toContain("178");
    expect(mid).not.toContain("177.6");
  });

  it("names the baselines nobody has measured, once", () => {
    const built = sheet();
    expect(built.unmeasuredBaselines).toContain("dry end");
    expect(built.unmeasuredBaselines).toContain("first crack");
    // Deduplicated — eight Maillard rows lean on the same two baselines.
    expect(new Set(built.unmeasuredBaselines).size).toBe(
      built.unmeasuredBaselines.length,
    );
  });

  it("carries each condition's source so a guess can say so", () => {
    expect(rowFor(sheet(), "Mid Maillard")?.conditionSource).toBe(
      "STARTING_GUESS",
    );
    // An event fires when it fires. There is no number, so there is no source.
    expect(rowFor(sheet(), "First crack")?.conditionSource).toBeNull();
  });
});

describe("action prose", () => {
  it("never reports telemetry the application does not have", () => {
    const prose = [...sheet().rows.map((r) => r.action), ...RUN_SHEET_RULES].join(
      " ",
    );
    // No rate-of-rise reading, and no claim about what BT is doing right now.
    expect(prose).not.toMatch(/\bRoR\b/);
    expect(prose).not.toMatch(/BT still climbing|bead temperature flattening/i);
  });

  it("writes guidance as intent rather than as observation", () => {
    expect(rowFor(sheet(), "Mid Maillard")?.action).toMatch(
      /Aim for easing momentum/,
    );
  });

  it("keeps rate of rise out of the rules as a target", () => {
    expect(RUN_SHEET_RULES.join(" ")).not.toMatch(/RoR (under|over) \d/);
  });
});

describe("provenance", () => {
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

  it("says which roast the sheet was built on, in brown", () => {
    const built = sheet({ reference });
    expect(built.derivation).toBe("Built on batch 10 · Kenya Kiambu AA");
    expect(built.derivationToneClass).toBe("text-brown");
  });

  it("flags a sheet built with no saved plan", () => {
    const built = sheet();
    expect(built.derivation).toContain("no plan saved");
    // Amber, not muted — these are defaults, not decisions.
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
