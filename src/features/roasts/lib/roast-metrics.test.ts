import { describe, expect, it } from "vitest";
import {
  developmentSeconds,
  dtrPct,
  formatDevelopmentTime,
  formatDtr,
  formatWeightLoss,
  weightLossPct,
} from "./roast-metrics";
import { METRIC_FIXTURES } from "./roast-metrics.fixtures";
import { queryRoasts } from "../../../test/db";

describe("roast metrics", () => {
  it.each(METRIC_FIXTURES)("$name", (fixture) => {
    expect(weightLossPct(fixture)).toBe(fixture.expected.weightLossPct);
    expect(developmentSeconds(fixture)).toBe(
      fixture.expected.developmentSeconds,
    );
    expect(dtrPct(fixture)).toBe(fixture.expected.dtrPct);
  });

  /**
   * The §6 contract in one assertion: the frontend's live-preview arithmetic
   * and the API's resolver must agree to the last digit. If this fails, one of
   * the two changed and the other did not — which is exactly the silent drift
   * §6 exists to prevent.
   */
  it("agrees with the API's derivation for every seeded roast", () => {
    const { edges } = queryRoasts({ first: 100 });
    expect(edges.length).toBeGreaterThan(0);

    for (const { node } of edges) {
      expect(weightLossPct(node) ?? null).toBe(node.weightLossPct);
      expect(developmentSeconds(node) ?? null).toBe(node.developmentSeconds);
      expect(dtrPct(node) ?? null).toBe(node.dtrPct);
    }
  });

  it("formats nulls as the em dash rather than NaN", () => {
    expect(formatWeightLoss(null)).toBe("—");
    expect(formatDtr(undefined)).toBe("—");
    expect(formatDevelopmentTime(null)).toBe("—");
  });

  it("formats real values the way the design does", () => {
    expect(formatWeightLoss(14.666666666666666)).toBe("14.7%");
    expect(formatDtr(18.30985915492958)).toBe("18.3%");
    expect(formatDevelopmentTime(104)).toBe("1:44");
  });
});
