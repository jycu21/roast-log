import { describe, expect, it } from "vitest";
import { celsiusText, clockText, dayDotMonth, formatDay, gramsText, kgText, percentText, scoreText, shortDay } from "./display";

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
});
