import { describe, expect, it } from "vitest";
import type { RoasterSize } from "../../../shared/api/contracts";
import { cardInitial, cardMark, checkNewSize, controlLine, nearestSheetSize, sizeLine } from "./roasters";

const size = (grams: number, rows: number | null, chargeC: number | null = 212): RoasterSize => ({
  grams,
  chargeC,
  rows: rows === null ? null : Array.from({ length: rows }, (_, i) => ({
    id: `r${i}`, time: { kind: "CLOCK" as const, seconds: i * 60 }, stage: "", watchFor: "", settings: {},
  })),
});

describe("roaster card text", () => {
  it("marks a card with the last word of the name and its first letter", () => {
    expect(cardMark("Kaleido M10")).toBe("M10");
    expect(cardMark("Bullet")).toBe("Bullet");
    expect(cardInitial("kaleido M10")).toBe("K");
  });

  it("lists controls in capitals", () => {
    const control = (name: string) => ({ id: name, name, unit: "", min: null, max: null, step: 1 });
    expect(controlLine([control("Heat"), control("Air"), control("Drum")])).toBe("HEAT · AIR · DRUM");
  });
});

describe("sizeLine", () => {
  it("says the charge and step count, or that there is no sheet", () => {
    expect(sizeLine(size(1000, 7))).toBe("Charge BT 212 °C · 7 steps");
    expect(sizeLine(size(900, null))).toBe("No sheet yet");
  });
});

describe("nearestSheetSize", () => {
  const sizes = [size(1000, 7), size(900, null), size(800, 6), size(600, 3)];

  it("picks the closest other size that has a sheet", () => {
    expect(nearestSheetSize(sizes, 900)?.grams).toBe(1000);
    expect(nearestSheetSize(sizes, 700)?.grams).toBe(800);
    expect(nearestSheetSize(sizes, 1000)?.grams).toBe(800);
  });

  it("has nothing to copy when no other size has a sheet", () => {
    expect(nearestSheetSize([size(1000, 7), size(900, null)], 1000)).toBeNull();
  });
});

describe("checkNewSize", () => {
  it("takes a weight of at least 100 g that is not there yet", () => {
    expect(checkNewSize(" 750 ", [size(1000, 7)])).toEqual({ ok: true, grams: 750 });
  });

  it("takes a weight to the hundredth of a gram", () => {
    expect(checkNewSize("833.33", [size(1000, 7)])).toEqual({ ok: true, grams: 833.33 });
  });

  it.each(["", "abc", "50", "12.5", "833.333"])("refuses %j as a weight", (text) => {
    expect(checkNewSize(text, [])).toEqual({ ok: false, message: "Enter a batch weight in grams." });
  });

  it("refuses a size that already exists", () => {
    expect(checkNewSize("1000", [size(1000, 7)])).toEqual({ ok: false, message: "1000 g already exists." });
  });
});
