import { describe, expect, it } from "vitest";
import {
  EMPTY_OUTCOME,
  outcomeHint,
  toggleOutcome,
  type OutcomeSelection,
} from "../lib/outcome-selection";

describe("outcome toggle", () => {
  it("fills the primary slot first", () => {
    expect(toggleOutcome(EMPTY_OUTCOME, "FLAT")).toEqual({
      primary: "FLAT",
      secondary: null,
      versusPrevious: null,
    });
  });

  it("fills the secondary slot once a primary exists", () => {
    const one = toggleOutcome(EMPTY_OUTCOME, "ASHY");
    expect(toggleOutcome(one, "THIN_BODY")).toMatchObject({
      primary: "ASHY",
      secondary: "THIN_BODY",
    });
  });

  it("promotes the secondary when the primary is clicked off", () => {
    const both: OutcomeSelection = {
      primary: "ASHY",
      secondary: "THIN_BODY",
      versusPrevious: null,
    };
    // Not a clear-both: correcting a mis-tap should stay cheap.
    expect(toggleOutcome(both, "ASHY")).toMatchObject({
      primary: "THIN_BODY",
      secondary: null,
    });
  });

  it("clears only the secondary when the secondary is clicked off", () => {
    const both: OutcomeSelection = {
      primary: "ASHY",
      secondary: "THIN_BODY",
      versusPrevious: null,
    };
    expect(toggleOutcome(both, "THIN_BODY")).toMatchObject({
      primary: "ASHY",
      secondary: null,
    });
  });

  it("replaces the secondary when a third is clicked", () => {
    const both: OutcomeSelection = {
      primary: "ASHY",
      secondary: "THIN_BODY",
      versusPrevious: null,
    };
    expect(toggleOutcome(both, "BAKED")).toMatchObject({
      primary: "ASHY",
      secondary: "BAKED",
    });
  });

  it("never disturbs the vs-previous answer", () => {
    const withVs: OutcomeSelection = {
      primary: "ASHY",
      secondary: null,
      versusPrevious: "BETTER",
    };
    expect(toggleOutcome(withVs, "FLAT").versusPrevious).toBe("BETTER");
    expect(toggleOutcome(withVs, "ASHY").versusPrevious).toBe("BETTER");
  });
});

describe("outcome hint", () => {
  it("says a primary is required, in brass, until one is picked", () => {
    expect(outcomeHint(EMPTY_OUTCOME)).toEqual({
      text: "primary outcome required to save",
      toneClass: "text-brass",
    });
  });

  it("names the pair once both are picked", () => {
    expect(
      outcomeHint({
        primary: "SWEET_AND_CLEAR",
        secondary: "THIN_BODY",
        versusPrevious: null,
      }).text,
    ).toBe("Sweet & clear · Thin body");
  });

  it("says so explicitly when there is no secondary", () => {
    expect(
      outcomeHint({
        primary: "FLAT",
        secondary: null,
        versusPrevious: null,
      }).text,
    ).toBe("Flat · no secondary");
  });
});
