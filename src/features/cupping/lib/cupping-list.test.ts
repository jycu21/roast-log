import { describe, expect, it } from "vitest";
import type { RoastSummary } from "../../../shared/api/contracts";
import { cupped, cuppingLabel, filterCupped, needsOutline, notCupped, restedDays, skippedCupping, sortCupped, verdictText } from "./cupping-list";

const roast = (number: string, roastDate: string, cuppedOn: string | null, over: Partial<RoastSummary> = {}) =>
  ({ id: number, number, roastDate, cuppedOn, lotId: "inzovu", lotTitle: "Inzovu PB", score: null, verdict: null, tastingNotes: [], ...over }) as RoastSummary;
const any = { lotId: null, score: "Any", verdict: null, search: "" } as const;
const numbers = (list: RoastSummary[]) => list.map((r) => r.number);

const roasts = [
  roast("R-001", "2026-11-01", "2026-11-08", { score: 84.25, verdict: "LIGHT", tastingNotes: [{ word: "Black tea", family: "Floral", group: "Black Tea" }] }),
  roast("R-002", "2026-11-14", null),
  roast("R-003", "2026-11-14", null),
  roast("R-004", "2026-11-20", "2026-11-25", { score: 86.25, verdict: "MEDIUM", lotId: "guji", lotTitle: "Guji Natural", tastingNotes: [{ word: "jasmine", family: "Floral", group: "Floral" }] }),
  roast("R-005", "2026-11-22", "2026-11-25", { score: 85, verdict: "MEDIUM" }),
];

describe("rest days", () => {
  it("counts to today before cupping and to the cupping after", () => {
    expect(restedDays(roast("R-1", "2026-12-08", null), "2026-12-11")).toBe(3);
    expect(restedDays(roast("R-1", "2026-12-01", "2026-12-06"), "2026-12-11")).toBe(5);
  });
});

describe("the cupping list", () => {
  it("splits roasts into not cupped and cupped, newest roast first", () => {
    expect(numbers(notCupped(roasts))).toEqual(["R-003", "R-002"]);
    expect(numbers(cupped(roasts))).toEqual(["R-005", "R-004", "R-001"]);
  });

  it("labels the title with both counts, or says there are none", () => {
    expect(cuppingLabel(roasts)).toBe("3 cupped · 2 not cupped yet");
    expect(cuppingLabel(roasts.filter((r) => r.cuppedOn === null))).toBe("No cuppings yet");
  });

  it("keeps skipped roasts out of notCupped and counts them separately", () => {
    const withSkipped = [...roasts, roast("R-000", "2026-10-01", null, { skipCupping: true })];
    expect(numbers(notCupped(withSkipped))).toEqual(["R-003", "R-002"]);
    expect(numbers(skippedCupping(withSkipped))).toEqual(["R-000"]);
    expect(cuppingLabel(withSkipped)).toBe("3 cupped · 2 not cupped yet · 1 skipped");
    expect(cuppingLabel([roast("R-000", "2026-10-01", null, { skipCupping: true })])).toBe("No cuppings yet · 1 skipped");
  });

  it("sorts by the newest cupping by default, and by any column", () => {
    expect(numbers(sortCupped(cupped(roasts), null))).toEqual(["R-005", "R-004", "R-001"]);
    expect(numbers(sortCupped(cupped(roasts), { column: "SCA", direction: "asc" }))).toEqual(["R-001", "R-005", "R-004"]);
    expect(numbers(sortCupped(cupped(roasts), { column: "Rested", direction: "desc" }))).toEqual(["R-001", "R-004", "R-005"]);
  });

  it("filters by lot, score band, verdict and search", () => {
    const list = cupped(roasts);
    expect(numbers(filterCupped(list, { ...any, lotId: "guji" }))).toEqual(["R-004"]);
    expect(numbers(filterCupped(list, { ...any, score: "86 and up" }))).toEqual(["R-004"]);
    expect(numbers(filterCupped(list, { ...any, score: "84 to 86" }))).toEqual(["R-005", "R-001"]);
    expect(numbers(filterCupped(list, { ...any, verdict: "MEDIUM" }))).toEqual(["R-005", "R-004"]);
    expect(numbers(filterCupped(list, { ...any, search: "BLACK TEA" }))).toEqual(["R-001"]);
    expect(numbers(filterCupped(list, { ...any, search: "guji" }))).toEqual(["R-004"]);
  });

  it("names verdicts and outlines pale dots", () => {
    expect(verdictText("MEDIUM_DARK")).toBe("Medium dark");
    expect(verdictText(null)).toBe("—");
    expect(needsOutline("#FFFDE9")).toBe(true);
    expect(needsOutline("#F47D29")).toBe(false);
  });
});
