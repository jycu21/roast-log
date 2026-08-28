import { describe, expect, it } from "vitest";
import { normaliseRangeText, parseRange, rangeSeconds } from "./range";

describe("tidying a range on blur", () => {
  it("masks each bound of a clock range", () => {
    expect(normaliseRangeText("515-535", "clock")).toBe("5:15–5:35");
  });

  it("uses the design's en dash, never the typed hyphen", () => {
    expect(normaliseRangeText("212 - 214", "number")).toBe("212–214");
  });

  it("leaves a lone bound alone rather than doubling it", () => {
    // "3" becoming "3–3" is the exact bug HANDOFF.md §6 records. Deferring it
    // to blur would not make it correct.
    expect(normaliseRangeText("6", "number")).toBe("6");
    expect(normaliseRangeText("515", "clock")).toBe("5:15");
  });

  it("passes an already-tidy range through unchanged", () => {
    expect(normaliseRangeText("5:15–5:35", "clock")).toBe("5:15–5:35");
    expect(normaliseRangeText("6–7", "number")).toBe("6–7");
  });

  it("keeps an empty field empty", () => {
    expect(normaliseRangeText("", "clock")).toBe("");
    expect(normaliseRangeText("   ", "number")).toBe("");
  });

  it("keeps a bound it cannot read rather than discarding it", () => {
    // Losing what someone typed is worse than showing it back to them.
    expect(normaliseRangeText("abc", "clock")).toBe("abc");
  });

  it("round-trips through parseRange", () => {
    const tidied = normaliseRangeText("515-535", "clock");
    expect(rangeSeconds(parseRange(tidied)!)).toEqual([315, 335]);
  });
});
