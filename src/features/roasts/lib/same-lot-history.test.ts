import { describe, expect, it } from "vitest";

import { sameLotHistory, type HistoryRoast } from "./same-lot-history";

const roast = (over: Partial<HistoryRoast> & { id: string }): HistoryRoast => ({
  greenLotId: "kenya",
  machineBatchProfileId: "Kaleido M10:600",
  batch: over.id,
  roastDate: "2026-08-01",
  isReference: false,
  cuppingVerdict: "NOT_YET_CUPPED",
  ...over,
});

describe("narrative history is not numeric evidence", () => {
  const lot = "kenya";
  const roasts = [
    roast({ id: "a" }),
    // Predates profiles. Still a roast of this lot that really happened.
    roast({ id: "b", machineBatchProfileId: null }),
    // A different profile. Also a roast of this lot.
    roast({ id: "c", machineBatchProfileId: "Kaleido M10:1000" }),
    roast({ id: "d", greenLotId: "colombia" }),
  ];

  it("shows every roast of this lot, whatever profile it was on", () => {
    // "You roasted this lot in March" is TRUE without a profile. Hiding it
    // would lose real history to protect a numeric pool it never enters.
    expect(sameLotHistory(roasts, lot).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("marks which of them can contribute numbers, and which cannot", () => {
    const shown = sameLotHistory(roasts, lot, "Kaleido M10:600");
    expect(shown.find((r) => r.id === "a")?.numericEvidence).toBe(true);
    expect(shown.find((r) => r.id === "b")?.numericEvidence).toBe(false);
    expect(shown.find((r) => r.id === "c")?.numericEvidence).toBe(false);
  });

  it("says WHY a roast contributes no numbers, rather than dropping it", () => {
    const shown = sameLotHistory(roasts, lot, "Kaleido M10:600");
    expect(shown.find((r) => r.id === "b")?.excludedBecause).toMatch(
      /batch profile was not recorded/i,
    );
    expect(shown.find((r) => r.id === "c")?.excludedBecause).toMatch(
      /different batch profile/i,
    );
  });

  it("excludes another lot entirely, which is a different question", () => {
    expect(sameLotHistory(roasts, lot).map((r) => r.id)).not.toContain("d");
  });

  it("shows history even when no profile has been chosen yet", () => {
    const shown = sameLotHistory(roasts, lot, null);
    expect(shown).toHaveLength(3);
    expect(shown.every((r) => r.numericEvidence === false)).toBe(true);
  });
});
