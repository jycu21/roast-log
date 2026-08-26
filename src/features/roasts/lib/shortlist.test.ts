import { describe, expect, it } from "vitest";

import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { relevantCoffees, SHORTLIST_PROCESS_LIMIT, type ShortlistCandidate } from "./shortlist";

const lot = (over: Partial<ShortlistCandidate> & { id: string }): ShortlistCandidate => ({
  lotId: over.id,
  name: over.id,
  densityGramsPerLitre: 800,
  moisturePct: 10.5,
  baseProcess: "WASHED",
  processingTraits: [],
  isReference: false,
  approved: false,
  lastRoastDate: "2026-01-01",
  ...over,
});

const target = {
  densityGramsPerLitre: 842,
  moisturePct: 10.4,
  baseProcess: "WASHED" as const,
  processingTraits: [],
};

describe("a shortlist of separate questions, not a ranking", () => {
  const candidates = [
    lot({ id: "kenya", densityGramsPerLitre: 842, moisturePct: 10.4, baseProcess: "WASHED" }),
    lot({ id: "guatemala", densityGramsPerLitre: 806, moisturePct: 10.6, baseProcess: "WASHED" }),
    lot({ id: "ethiopia", densityGramsPerLitre: 724, moisturePct: 10.9, baseProcess: "NATURAL" }),
  ];

  it("keeps ALL reasons when one coffee answers several questions", () => {
    const [first] = relevantCoffees({ target, candidates, heuristic: GENERIC_V1 });
    expect(first!.reasons).toEqual(["NEAREST_DENSITY", "NEAREST_MOISTURE", "SAME_BASE_PROCESS"]);
  });

  it("lists that coffee once even so", () => {
    const list = relevantCoffees({ target, candidates, heuristic: GENERIC_V1 });
    expect(list.filter((c) => c.lotId === "kenya")).toHaveLength(1);
  });

  it("reports real differences and never a score", () => {
    const [first] = relevantCoffees({ target, candidates, heuristic: GENERIC_V1 });
    expect(first!.differences).toEqual({
      densityGramsPerLitre: 0,
      moisturePct: 0,
      sameBaseProcess: true,
    });
    expect(first).not.toHaveProperty("score");
  });

  it("gets nothing from an unrecorded process", () => {
    const list = relevantCoffees({
      target: { ...target, baseProcess: "UNKNOWN_OTHER" },
      candidates,
      heuristic: GENERIC_V1,
    });
    expect(list.every((c) => !c.reasons.includes("SAME_BASE_PROCESS"))).toBe(true);
  });

  it("does not make two unknown processes match each other", () => {
    // UNKNOWN_OTHER is neither a wildcard nor an unknown-only island. Two
    // coffees nobody recorded a process for have nothing in common but that.
    const list = relevantCoffees({
      target: { ...target, baseProcess: "UNKNOWN_OTHER" },
      candidates: [lot({ id: "mystery", densityGramsPerLitre: 500, moisturePct: 20, baseProcess: "UNKNOWN_OTHER" })],
      heuristic: GENERIC_V1,
    });
    expect(list.flatMap((c) => c.reasons)).not.toContain("SAME_BASE_PROCESS");
  });

  it("matches a trait only when BOTH sides recorded one", () => {
    // An empty list shares nothing with anything, including another empty list.
    // The old SAME_FERMENTATION needed a special case for that; this does not.
    const anaerobic = [lot({ id: "colombia", processingTraits: [{ type: "ANAEROBIC" }] })];
    expect(
      relevantCoffees({
        target: { ...target, processingTraits: [{ type: "ANAEROBIC" }] },
        candidates: anaerobic,
        heuristic: GENERIC_V1,
      })[0]!.reasons,
    ).toContain("SHARED_PROCESSING_TRAITS");

    expect(
      relevantCoffees({ target, candidates: anaerobic, heuristic: GENERIC_V1 })[0]?.reasons ?? [],
    ).not.toContain("SHARED_PROCESSING_TRAITS");
  });

  it("lets the two nearest questions have different winners", () => {
    // Exactly the information a single ordering destroys by collapsing them.
    const list = relevantCoffees({
      target: { ...target, densityGramsPerLitre: 800, moisturePct: 10.9 },
      candidates,
      heuristic: GENERIC_V1,
    });
    const byDensity = list.find((c) => c.reasons.includes("NEAREST_DENSITY"));
    const byMoisture = list.find((c) => c.reasons.includes("NEAREST_MOISTURE"));
    expect(byDensity!.lotId).not.toBe(byMoisture!.lotId);
  });

  it("marks voting rights per axis, and drops nobody for lacking them", () => {
    const list = relevantCoffees({ target, candidates, heuristic: GENERIC_V1 });
    const kenya = list.find((c) => c.lotId === "kenya")!;
    const guatemala = list.find((c) => c.lotId === "guatemala")!;
    expect(kenya.mayVoteOnCharge).toBe(true);
    // 806 is MID density against the target's 842 HIGH.
    expect(guatemala.mayVoteOnCharge).toBe(false);
    expect(list.map((c) => c.lotId)).toContain("guatemala");
  });

  it("caps the process rows as a DISPLAY limit, not a comparability claim", () => {
    const many = Array.from({ length: 9 }, (_, i) =>
      lot({ id: `washed-${i}`, densityGramsPerLitre: 600 + i, baseProcess: "WASHED" }),
    );
    const list = relevantCoffees({ target, candidates: many, heuristic: GENERIC_V1 });
    const processOnly = list.filter(
      (c) => c.reasons.length === 1 && c.reasons[0] === "SAME_BASE_PROCESS",
    );
    expect(processOnly.length).toBeLessThanOrEqual(SHORTLIST_PROCESS_LIMIT);
  });

  it("prefers reference and approved roasts when the cap bites", () => {
    const many = [
      ...Array.from({ length: 6 }, (_, i) => lot({ id: `plain-${i}`, densityGramsPerLitre: 600 + i })),
      lot({ id: "reference", densityGramsPerLitre: 605, isReference: true }),
    ];
    const list = relevantCoffees({ target, candidates: many, heuristic: GENERIC_V1 });
    expect(list.map((c) => c.lotId)).toContain("reference");
  });

  it("cannot answer a nearest question without the measurement", () => {
    const list = relevantCoffees({
      target,
      candidates: [lot({ id: "unmeasured", densityGramsPerLitre: null, moisturePct: null })],
      heuristic: GENERIC_V1,
    });
    expect(list.flatMap((c) => c.reasons)).not.toContain("NEAREST_DENSITY");
  });
});
