import { describe, expect, it } from "vitest";
import { M10_CONFIG } from "../../../entities/roast/machine";
import { authoredStartingProfiles } from "../../../entities/roast/batch-profile";
import { runSheetForRoast } from "./run-sheet-for-roast";

/**
 * A run sheet is built from the ACCEPTED PLAN, not from today's configuration.
 *
 * This is the assertion that keeps a roast's record honest a year later. If the
 * sheet re-read the live machine, retiring a channel or adding one would
 * silently rewrite what an old roast was run against — and the columns would
 * stop matching the setpoints stored beside them.
 */

const PROFILE = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 600,
)!;

/** A plan accepted on a machine that exposes gas and a damper — never an M10. */
const acceptedOnAnotherMachine = () =>
  ({
    resolution: {
      machineSnapshot: {
        name: "Custom drum",
        controlChannels: [
          {
            id: "gas",
            role: "ENERGY_INPUT",
            label: "Gas",
            unit: "KPA",
            min: 0,
            max: 5,
            increment: 0.1,
            ordinal: 1,
          },
          {
            id: "damper",
            role: "AIRFLOW",
            label: "Damper",
            unit: "OTHER",
            min: 0,
            max: 10,
            increment: 1,
            ordinal: 2,
          },
        ],
        sensors: [],
      },
      resolvedPlan: {
        resolvedSequence: [
          {
            stepId: "charge",
            stage: "Charge",
            trigger: {
              kind: "TIME",
              atSeconds: { value: 0, source: "MACHINE_DEFAULT" },
            },
            setpoints: [{ channelId: "gas", value: 3 }],
          },
        ],
        resolvedCues: [],
      },
    },
  }) as never;

const roast = (over: Record<string, unknown> = {}) => ({
  batch: "07",
  greenLot: { name: "Las Brisas" },
  batchProfile: PROFILE,
  plan: {
    chargeBias: "STANDARD" as const,
    cupGoal: "OMNI" as const,
    chargeTempC: { low: "211", high: "211" },
    drying: { low: "5:15", high: "5:35" },
    maillard: { low: "3:05", high: "3:25" },
    development: { low: "1:15", high: "1:30" },
    deltaBtC: { low: "6", high: "7" },
  },
  ...over,
});

describe("building a sheet from a saved roast", () => {
  it("uses the accepted plan's machine snapshot, not today's machine", () => {
    const built = runSheetForRoast(
      roast({ savedPlan: acceptedOnAnotherMachine() }),
    )!;

    expect(built.sheet.columns.map((column) => column.label)).toEqual([
      "Gas",
      "Damper",
    ]);
    // The roast's batch profile is still an M10 one. That must not put an M10
    // column on a sheet the plan was never written against.
    expect(built.sheet.columns.map((column) => column.label)).not.toContain(
      "Heat",
    );
  });

  it("uses the accepted plan's own sequence rather than re-resolving one", () => {
    const built = runSheetForRoast(
      roast({ savedPlan: acceptedOnAnotherMachine() }),
    )!;

    expect(built.sheet.rows).toHaveLength(1);
    expect(built.sheet.rows[0]?.stage).toBe("Charge");
    // Seventeen rows would mean the profile had been re-resolved behind the
    // accepted plan's back.
    expect(built.sequence).toHaveLength(1);
  });

  it("falls back to the batch profile only when no plan was accepted", () => {
    const built = runSheetForRoast(roast())!;
    // The legacy path: no snapshot to read, so the M10's authored
    // configuration is all there is.
    expect(built.sheet.columns.map((column) => column.label)).toEqual([
      "Heat",
      "Air",
      "Drum",
    ]);
    expect(built.sheet.rows.length).toBeGreaterThan(1);
  });

  it("builds no sheet at all when there is neither a plan nor a profile", () => {
    expect(
      runSheetForRoast({
        batch: "07",
        greenLot: { name: "Las Brisas" },
        batchProfile: null,
        plan: null,
      }),
    ).toBeNull();
  });
});
