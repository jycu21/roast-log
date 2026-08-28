import { describe, expect, it } from "vitest";
import { planDifferenceSentence } from "./experiment-prefill";

/**
 * The prefill states a difference between two windows that were BOTH already
 * decided and displayed. It must never invent one.
 */
describe("the suggested intended change", () => {
  it("states the difference between the accepted plan and the baseline's", () => {
    expect(planDifferenceSentence("2:15–2:45", "2:30–3:00")).toBe(
      "Maillard target −15 s",
    );
    expect(planDifferenceSentence("3:00–3:30", "2:30–3:00")).toBe(
      "Maillard target +30 s",
    );
  });

  it("names the window it is talking about", () => {
    expect(planDifferenceSentence("1:00–1:30", "1:30–2:00", "Drying target")).toBe(
      "Drying target −30 s",
    );
  });

  it("says nothing when the two plans are not comparable", () => {
    // No baseline plan, no baseline window, nothing readable, or no difference
    // at all. Each of these is a reason to leave the roaster's box empty.
    expect(planDifferenceSentence("2:15–2:45", null)).toBeNull();
    expect(planDifferenceSentence(null, "2:30–3:00")).toBeNull();
    expect(planDifferenceSentence("", "2:30–3:00")).toBeNull();
    expect(planDifferenceSentence("not a range", "2:30–3:00")).toBeNull();
    expect(planDifferenceSentence("2:30–3:00", "2:30–3:00")).toBeNull();
  });
});
