import { describe, expect, it } from "vitest";
import {
  addNote, attributesOf, familyCounts, pathOf, penaltyOf, scoreOf, textOn, toggleUpToTwo, wheelLabel, wheelMatches, wheelSegments, workingLine,
} from "./cupping-form";

describe("cupping form", () => {
  it("finds wheel words after two letters", () => {
    expect(wheelMatches("a")).toEqual([]);
    expect(wheelMatches("apple").map((m) => [m.word, pathOf(m.family, m.group)])).toEqual([["Pineapple", "Fruity › Other fruit"], ["Apple", "Fruity › Other fruit"]]);
    expect(pathOf("Floral", "Floral")).toBe("Floral");
  });

  it("keeps notes to five, without repeats, in lower case", () => {
    let notes = addNote([], { word: "Jasmine", family: "Floral", group: "Floral" });
    notes = addNote(notes, { word: "jasmine", family: "Floral", group: "Floral" });
    expect(notes).toEqual([{ word: "jasmine", family: "Floral", group: "Floral" }]);
    for (const word of ["a1", "a2", "a3", "a4", "a5"]) notes = addNote(notes, { word, family: null, group: null });
    expect(notes).toHaveLength(5);
    expect(familyCounts(notes)).toEqual({ Floral: 1 });
  });

  it("scores only when all eight are picked, taking off cup penalties", () => {
    const scores = attributesOf(null);
    expect(scoreOf(scores, 1, 0, 0)).toBeNull();
    const all = { fragrance: 7, aroma: 7, flavour: 7, aftertaste: 7, acidity: 6, sweetness: 6, mouthfeel: 6, overall: 6 };
    expect(scoreOf(all, 1, 2, 2)).toMatchObject({ sum: 52, score: 87 });
    expect(scoreOf(all, 5, 1, 1)).toMatchObject({ score: 81 });
    expect(penaltyOf(5, 1, 1)).toBe(6);
    expect(penaltyOf(1, 1, 1)).toBe(0);
    expect(workingLine(52, 86.875, 0)).toBe("0.65625 × 52 + 52.75 = 86.88");
    expect(workingLine(52, 80.875, 6)).toBe("0.65625 × 52 + 52.75 − 6 = 80.88");
  });

  it("allows up to two picks", () => {
    expect(toggleUpToTwo(["SWEET", "SOUR"], "BITTER")).toEqual(["SWEET", "SOUR"]);
    expect(toggleUpToTwo(["SWEET", "SOUR"], "SOUR")).toEqual(["SWEET"]);
  });

  it("draws the wheel as the design does", () => {
    const [floral] = wheelSegments();
    expect(floral!.d).toBe("M94.2 14.1A134 134 0 0 1 185.8 14.1L159.8 85.5A58 58 0 0 0 120.2 85.5Z");
    expect(wheelLabel("Sour/Fermented")).toBe("Sour/Ferm.");
    expect(textOn("#FFFDE9")).toBe("#161512");
    expect(textOn("#0A091A")).toBe("#FFFFFF");
  });
});
