import { describe, expect, it } from "vitest";
import {
  agtronDeltaText, celsiusText, clockText, dayDotMonth, formatDay, gramsText, kgText, lossText, lossWorking, percentText, scoreText, shortDay,
  stockAfterText, weightLossText,
} from "./display";

describe("roast log display", () => {
  it("writes days as the design does", () => {
    expect(formatDay("2026-12-02")).toBe("02 Dec 2026");
    expect(shortDay("2026-12-08")).toBe("08 Dec");
    expect(dayDotMonth("2026-12-12")).toBe("12.12");
  });

  it("writes numbers with their fixed precision", () => {
    expect(percentText(0.12345)).toBe("12.3%");
    expect(kgText(5000)).toBe("5.0");
    expect(kgText(10250)).toBe("10.3");
    expect(scoreText(85)).toBe("85.00");
    expect(scoreText(84.25)).toBe("84.25");
    expect(clockText(516)).toBe("8:36");
    expect(gramsText(1000)).toBe("1000 g");
    expect(celsiusText(214)).toBe("214 °C");
  });

  it("shows a dash for anything not recorded", () => {
    expect([percentText(null), scoreText(null), clockText(null), gramsText(null), celsiusText(null)]).toEqual(["—", "—", "—", "—", "—"]);
  });

  it("shows weight loss to 2 decimals with its sum", () => {
    expect(lossText(0.1236)).toBe("12.36%");
    expect(lossText(0.138)).toBe("13.80%");
    expect(lossText(null)).toBe("—");
    expect(lossWorking(1000, 876.4)).toBe("(1000 − 876.4) ÷ 1000 = 12.36%");
  });

  it("says what stock is left after a roast, and when there is not enough", () => {
    expect(stockAfterText(5000, 1000)).toBe("4.00 kg");
    expect(stockAfterText(1400, 833.33)).toBe("0.57 kg");
    expect(stockAfterText(1400, 2000)).toBe("not enough stock (1.4 kg left)");
    expect(stockAfterText(-200, 500)).toBe("not enough stock (0.0 kg left)");
    expect(stockAfterText(null, 1000)).toBeNull();
  });
});

describe("weight loss text", () => {
  it("says Not weighed only for a finished roast with no roasted weight", () => {
    expect(weightLossText(1000, null, false)).toBe("Not weighed");
    expect(weightLossText(1000, null, true)).toBe("—");
    expect(weightLossText(1000, 862, false)).toBe("13.80%");
  });
});

describe("Agtron delta text", () => {
  it("returns ground minus bean without float noise, or null when either is missing", () => {
    expect(agtronDeltaText({ bean: 69.5, ground: 93.6 })).toBe("Δ 24.1");
    expect(agtronDeltaText({ bean: 68, ground: 74 })).toBe("Δ 6");
    expect(agtronDeltaText({ bean: 70, ground: 68.5 })).toBe("Δ −1.5");
    expect(agtronDeltaText({ bean: 69.5, ground: null })).toBeNull();
    expect(agtronDeltaText({ bean: null, ground: 93.6 })).toBeNull();
  });
});
