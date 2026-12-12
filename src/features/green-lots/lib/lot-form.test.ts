import { describe, expect, it } from "vitest";
import {
  canAddProcess,
  displayTitle,
  draftOf,
  suggestionsFor,
  fieldsOf,
  formatDay,
  formatGrams,
  matchingProcesses,
  parseDay,
  parseGrams,
  titleLine,
} from "./lot-form";
import type { Lot } from "../../../shared/api/contracts";

describe("days", () => {
  it("shows a day as the design writes it", () => {
    expect(formatDay("2026-12-02")).toBe("02 Dec 2026");
  });

  it.each([
    ["02 Dec 2026", "2026-12-02"],
    ["2 december 2026", "2026-12-02"],
    ["2026-12-02", "2026-12-02"],
    ["", null],
  ])("reads %j", (text, day) => {
    expect(parseDay(text)).toBe(day);
  });

  it.each(["31 Feb 2026", "2026-13-01", "tomorrow", "Dec 2026"])("refuses %j", (text) => {
    expect(parseDay(text)).toBeUndefined();
  });
});

describe("grams", () => {
  it("groups thousands with a space and reads them back", () => {
    expect(formatGrams(10000)).toBe("10 000");
    expect(parseGrams("10 000")).toBe(10000);
    expect(parseGrams("10,000")).toBe(10000);
    expect(parseGrams("")).toBeNull();
  });

  it.each(["0", "-5", "12.5", "ten"])("refuses %j", (text) => {
    expect(parseGrams(text)).toBeUndefined();
  });
});

describe("title preview", () => {
  it("joins origin, process and crop in capitals, skipping blanks", () => {
    expect(titleLine({ origin: "Rwanda", process: "Washed", cropYear: "2025/26" })).toBe("RWANDA · WASHED · 2025/26 CROP");
    expect(titleLine({ origin: "Rwanda", process: null, cropYear: null })).toBe("RWANDA");
  });

  it("uses the short name when there is one", () => {
    expect(displayTitle({ name: " Rwanda Inzovu Peaberry " })).toBe("Rwanda Inzovu Peaberry");
  });
});

describe("process search", () => {
  const processes = ["Double washed", "Natural", "Washed", "Washed anaerobic"];

  it("keeps processes that contain the search", () => {
    expect(matchingProcesses(processes, "was")).toEqual(["Double washed", "Washed", "Washed anaerobic"]);
    expect(matchingProcesses(processes, "")).toEqual(processes);
  });

  it("offers to add the search unless a process already has that name", () => {
    expect(canAddProcess(processes, "was")).toBe(true);
    expect(canAddProcess(processes, "washed")).toBe(false);
    expect(canAddProcess(processes, " ")).toBe(false);
  });
});

describe("fieldsOf", () => {
  const draft = { ...draftOf(null), name: "Rwanda Inzovu Peaberry", received: "10 Dec 2026", receivedGrams: "10 000", altitudeMin: "1700", altitudeMax: "1900" };

  it("turns a draft into the fields to save", () => {
    const result = fieldsOf(draft);
    expect(result).toEqual({
      ok: true,
      fields: expect.objectContaining({
        name: "Rwanda Inzovu Peaberry", receivedDate: "2026-12-10", receivedGrams: 10000,
        altitudeMinM: 1700, altitudeMaxM: 1900, densityGramsPerLitre: null,
      }),
    });
  });

  it("sends no weight when green weight is not tracked", () => {
    const result = fieldsOf({ ...draft, tracked: false, receivedGrams: "junk" });
    expect(result.ok && result.fields.receivedGrams).toBeNull();
  });

  it("names every field it cannot read", () => {
    const result = fieldsOf({ ...draft, name: " ", received: "soon", altitudeMin: "2000", density: "x" });
    expect(result).toEqual({ ok: false, invalid: ["name", "altitudeMax", "received", "density"] });
  });
});

describe("suggestionsFor", () => {
  const lot = (fields: Partial<Lot>): Lot => ({
    id: "x", name: "x", origin: null, region: null, variety: null, altitudeMinM: null, altitudeMaxM: null,
    supplier: null, cropYear: null, receivedDate: null, process: null, receivedGrams: null, stockGrams: null,
    densityGramsPerLitre: null, moisturePct: null, ...fields,
  });

  it("keeps one spelling of each value, sorted", () => {
    expect(suggestionsFor([lot({ variety: "SL28" }), lot({ variety: "sl28" }), lot({ variety: "Bourbon" })], "variety")).toEqual(["Bourbon", "SL28"]);
  });

  it("starts origins from the usual countries and adds new ones", () => {
    const origins = suggestionsFor([lot({ origin: "Atlantis" }), lot({ origin: "rwanda" })], "origin");
    expect(origins).toContain("Atlantis");
    expect(origins).toContain("Ethiopia");
    expect(origins.filter((o) => o.toLowerCase() === "rwanda")).toEqual(["rwanda"]);
  });

  it("offers the regions used with the picked origin", () => {
    const lots = [lot({ origin: "Ethiopia", region: "Guji" }), lot({ origin: "ethiopia", region: "Yirgacheffe" }), lot({ origin: "Colombia", region: "Huila" })];
    expect(suggestionsFor(lots, "region", "Ethiopia")).toEqual(["Guji", "Yirgacheffe"]);
    expect(suggestionsFor(lots, "region", "Kenya")).toEqual([]);
    expect(suggestionsFor(lots, "region")).toEqual(["Guji", "Huila", "Yirgacheffe"]);
  });

  it("starts a new lot with no received date", () => {
    expect(draftOf(null).received).toBe("");
  });
});
