import { describe, expect, it } from "vitest";
import {
  clampPanelWidth,
  dtrFraction,
  filledSquares,
  restDays,
  sca104Score,
  stockGrams,
  weightLossFraction,
} from "./maths";

describe("dtr", () => {
  it("is (drop - FC) / drop", () => {
    // R-044: FC 8:40, drop 9:50
    expect(dtrFraction(520, 590)).toBeCloseTo(70 / 590, 10);
  });

  it("is null when either time is missing", () => {
    expect(dtrFraction(null, 590)).toBeNull();
    expect(dtrFraction(520, null)).toBeNull();
  });

  it("is null when drop is not after first crack", () => {
    expect(dtrFraction(590, 590)).toBeNull();
    expect(dtrFraction(600, 590)).toBeNull();
    expect(dtrFraction(0, 0)).toBeNull();
  });
});

describe("weightLoss", () => {
  it("is (charge - roasted) / charge", () => {
    expect(weightLossFraction(1000, 862)).toBeCloseTo(0.138, 10);
  });

  it("is null when either weight is missing or charge is not positive", () => {
    expect(weightLossFraction(null, 862)).toBeNull();
    expect(weightLossFraction(1000, null)).toBeNull();
    expect(weightLossFraction(0, 0)).toBeNull();
  });
});

describe("restDays", () => {
  it("counts calendar days from roast to cupping", () => {
    expect(restDays("2026-12-05", "2026-12-10")).toBe(5);
  });

  it("ignores the time of day", () => {
    expect(restDays("2026-12-05T23:50:00Z", "2026-12-06T00:10:00Z")).toBe(1);
  });

  it("crosses month and year ends", () => {
    expect(restDays("2026-12-28", "2027-01-04")).toBe(7);
  });

  it("is null when the cupping date is before the roast date", () => {
    expect(restDays("2026-12-10", "2026-12-05")).toBeNull();
    expect(restDays("2026-12-10", "2026-12-10")).toBe(0);
  });

  it("is null without both dates", () => {
    expect(restDays(null, "2026-12-10")).toBeNull();
    expect(restDays("2026-12-05", null)).toBeNull();
  });
});

describe("stockGrams", () => {
  it("is received minus every charge", () => {
    expect(stockGrams(10_000, [1000, 1000, 1000, 1000, 1000])).toBe(5000);
  });

  it("skips charges that were never weighed", () => {
    expect(stockGrams(10_000, [1000, null, 800])).toBe(8200);
  });

  it("is null when the lot's weight is not tracked", () => {
    expect(stockGrams(null, [1000])).toBeNull();
  });
});

describe("sca104Score", () => {
  it("is 0.65625 x sum + 52.75, rounded to the nearest 0.25", () => {
    const result = sca104Score([6, 6, 7, 5, 7, 6, 6, 6]);
    expect(result.sum).toBe(49);
    expect(result.raw).toBeCloseTo(84.90625, 10);
    expect(result.score).toBe(85);
  });

  it("rounds down when nearer the lower quarter", () => {
    // sum 50 -> 85.5625 -> 85.50
    expect(sca104Score([7, 7, 6, 6, 6, 6, 6, 6]).score).toBe(85.5);
  });

  it("rounds an exact half-quarter up", () => {
    // sum 52 -> 86.875, halfway between 86.75 and 87.00
    const result = sca104Score([7, 7, 7, 7, 6, 6, 6, 6]);
    expect(result.raw).toBe(86.875);
    expect(result.score).toBe(87);
  });

  it("spans 58 to 100 across the 1-9 range", () => {
    expect(sca104Score([1, 1, 1, 1, 1, 1, 1, 1]).score).toBe(58);
    expect(sca104Score([9, 9, 9, 9, 9, 9, 9, 9]).score).toBe(100);
  });

  it("takes 2 per non-uniform cup and 4 per defective cup", () => {
    const result = sca104Score([6, 6, 7, 5, 7, 6, 6, 6], { nonUniform: 1, defective: 1 });
    expect(result.raw).toBeCloseTo(84.90625 - 6, 10);
    expect(result.score).toBe(79);
  });

  it("refuses anything but eight attributes from 1 to 9", () => {
    expect(() => sca104Score([6, 6, 6])).toThrow();
    expect(() => sca104Score([0, 6, 6, 6, 6, 6, 6, 6])).toThrow();
    expect(() => sca104Score([10, 6, 6, 6, 6, 6, 6, 6])).toThrow();
    expect(() => sca104Score([6.5, 6, 6, 6, 6, 6, 6, 6])).toThrow();
  });
});

describe("filledSquares", () => {
  it("is round(pct / 5) of 20", () => {
    expect(filledSquares(100)).toBe(20);
    expect(filledSquares(66)).toBe(13);
    expect(filledSquares(19)).toBe(4);
    expect(filledSquares(11)).toBe(2);
    expect(filledSquares(0)).toBe(0);
  });

  it("stays within 0 to 20", () => {
    expect(filledSquares(-5)).toBe(0);
    expect(filledSquares(140)).toBe(20);
  });
});

describe("clampPanelWidth", () => {
  it("keeps the photo panel between 320 and 760 px", () => {
    expect(clampPanelWidth(480)).toBe(480);
    expect(clampPanelWidth(100)).toBe(320);
    expect(clampPanelWidth(2000)).toBe(760);
    expect(clampPanelWidth(500.6)).toBe(501);
  });
});
