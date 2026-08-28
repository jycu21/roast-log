import { describe, expect, it } from "vitest";
import {
  appendClockDigit,
  clockDigits,
  coerceClockDigits,
  maskClock,
  maskClockInput,
  popClockDigit,
  splitClockDigits,
} from "./clock-mask";
import { parseClock } from "./duration";

describe("typing a time, minutes first", () => {
  it("walks the example keystroke by keystroke", () => {
    expect(maskClock("4")).toBe("4:00");
    expect(maskClock("45")).toBe("4:50");
    expect(maskClock("452")).toBe("4:52");
  });

  it("reads 105 as one minute five", () => {
    expect(maskClock("105")).toBe("1:05");
    expect(maskClock("10")).toBe("1:00");
    expect(maskClock("1")).toBe("1:00");
  });

  it("shows nothing for nothing — never 0:00", () => {
    // An empty field means "not recorded". Rendering 0:00 would claim a
    // measurement of zero, which is a different fact entirely.
    expect(maskClock("")).toBe("");
    expect(splitClockDigits("")).toBeNull();
  });

  it("takes four digits as two-digit minutes", () => {
    expect(maskClock("1015")).toBe("10:15");
    expect(maskClock("2000")).toBe("20:00");
  });

  /**
   * The shifting boundary. This is what makes minutes-first workable at all:
   * seconds can never read 60 or more, so a digit that would push them there
   * belongs to the minutes.
   */
  it("moves the boundary rather than producing an impossible time", () => {
    expect(maskClock("46")).toBe("46:00");
    expect(maskClock("461")).toBe("46:10");
  });

  it("has no reading at all for digits that cannot be a time", () => {
    // 99:90 is not a time. Saying "nothing" is what lets the input layer
    // refuse the keystroke instead of rendering an impossible value.
    expect(splitClockDigits("999")).toBeNull();
  });

  it("never renders a seconds value of 60 or more", () => {
    for (let n = 0; n < 100000; n += 1) {
      const rendered = maskClock(String(n));
      if (rendered === "") continue;
      const seconds = Number(rendered.split(":")[1]);
      expect(seconds).toBeLessThan(60);
    }
  });

  it("stops at five digits", () => {
    expect(clockDigits("123456789")).toBe("12345");
  });
});

describe("what the box shows for what was typed", () => {
  it("ignores anything that is not a digit", () => {
    expect(maskClockInput("4:52")).toBe("4:52");
    expect(maskClockInput("4m52s")).toBe("4:52");
    expect(maskClockInput("abc")).toBe("");
  });

  it("round-trips its own output", () => {
    // The rendered form is re-read on every keystroke, so a value that does
    // not survive the round trip would drift as the user types.
    for (const digits of ["1", "10", "105", "452", "1015", "46", "461"]) {
      const rendered = maskClock(digits);
      expect(maskClockInput(rendered)).toBe(rendered);
    }
  });

  it("produces something parseClock accepts, always", () => {
    // The silent-null bug: `452` used to parse to undefined and save as null.
    for (const typed of ["4", "45", "452", "105", "1015", "46", "461"]) {
      const rendered = maskClockInput(typed);
      expect(parseClock(rendered)).toBeTypeOf("number");
    }
  });
});

describe("deleting", () => {
  it("takes 1:05 back to 1:00, as described", () => {
    expect(maskClock(popClockDigit("105"))).toBe("1:00");
  });

  /**
   * Minutes-first makes `100`, `10` and `1` render identically. Popping one
   * digit at a time would leave the box looking untouched for two presses
   * before it cleared, so every backspace has to move the display.
   */
  it("keeps deleting until the display actually changes", () => {
    expect(popClockDigit("100")).toBe("");
    expect(maskClock(popClockDigit("100"))).toBe("");
  });

  it("clears in two presses from 1:05", () => {
    const once = popClockDigit("105");
    expect(maskClock(once)).toBe("1:00");
    expect(maskClock(popClockDigit(once))).toBe("");
  });

  it("empties rather than underflowing", () => {
    expect(popClockDigit("")).toBe("");
    expect(popClockDigit("1")).toBe("");
  });
});

describe("adding a digit", () => {
  it("builds the example one keystroke at a time", () => {
    let digits = "";
    digits = appendClockDigit(digits, "4");
    expect(maskClock(digits)).toBe("4:00");
    digits = appendClockDigit(digits, "5");
    expect(maskClock(digits)).toBe("4:50");
    digits = appendClockDigit(digits, "2");
    expect(maskClock(digits)).toBe("4:52");
  });

  it("refuses a keystroke that would make an impossible time", () => {
    expect(appendClockDigit("99", "9")).toBe("99");
    // The reachable route to that same time still works.
    expect(maskClock(appendClockDigit("995", "9"))).toBe("99:59");
  });

  it("refuses anything that is not a digit", () => {
    expect(appendClockDigit("45", ":")).toBe("45");
    expect(appendClockDigit("45", "a")).toBe("45");
  });

  it("stops at the ceiling", () => {
    expect(appendClockDigit("12345", "6")).toBe("12345");
  });
});

/**
 * THE LOSSY-PADDING TRAP.
 *
 * "4" renders "4:00", whose digits are "400". Re-reading the field's own
 * display between keystrokes therefore inflates a one-digit buffer to three,
 * and the next keypress produces 40:05 where the user expected 4:50. Typing
 * must go through `appendClockDigit` against explicit state; this function is
 * only for values arriving from outside the field.
 */
describe("digits from outside the field", () => {
  it("reads a canonical time back", () => {
    expect(coerceClockDigits("9:44")).toBe("944");
    expect(maskClock(coerceClockDigits("9:44"))).toBe("9:44");
  });

  it("keeps the longest prefix that means something", () => {
    // 99999, 9999 and 999 all read as nothing; 99 reads as 99 minutes.
    expect(coerceClockDigits("99999")).toBe("99");
    expect(maskClock(coerceClockDigits("99999"))).toBe("99:00");
  });

  it("is empty for anything with no digits", () => {
    expect(coerceClockDigits("abc")).toBe("");
    expect(coerceClockDigits("")).toBe("");
  });

  it("shows why it must not be used on the field's own display", () => {
    // The buffer says one digit; the rendering says three.
    expect(coerceClockDigits(maskClock("4"))).toBe("400");
    expect(coerceClockDigits(maskClock("4"))).not.toBe("4");
  });
});
