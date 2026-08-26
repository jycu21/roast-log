import { describe, expect, it } from "vitest";

import { GENERIC_V1 } from "./generic-v1";

const { densityBand, moistureBand, choose, votingPolicy } = GENERIC_V1;

const green = (over: Partial<Parameters<typeof choose>[0]> = {}) => ({
  densityGramsPerLitre: 800,
  moisturePct: 10.5,
  baseProcess: "WASHED" as const,
  processingTraits: [],
  extra: [],
  ...over,
});

describe("the bands, at every edge", () => {
  // These are doing TWO jobs now — choosing the initial bias, and defining
  // per-axis history eligibility in 3e — so every edge is pinned.
  it.each([
    [null, null],
    [700, "LOW"],
    [749.9, "LOW"],
    [750, "MID"],
    [800, "MID"],
    [820, "MID"],
    [820.1, "HIGH"],
    [900, "HIGH"],
  ])("puts density %p in %p", (value, band) => {
    expect(densityBand(value)).toBe(band);
  });

  it.each([
    [null, null],
    [9.5, "LOW"],
    [9.99, "LOW"],
    [10.0, "MID"],
    [10.5, "MID"],
    [11.0, "MID"],
    [11.01, "HIGH"],
    [12.4, "HIGH"],
  ])("puts moisture %p in %p", (value, band) => {
    expect(moistureBand(value)).toBe(band);
  });
});

describe("the two decisions", () => {
  it("charges STRONGER for a dense coffee and GENTLER for a light one", () => {
    expect(choose(green({ densityGramsPerLitre: 845 })).chargeBias).toBe("STRONGER");
    expect(choose(green({ densityGramsPerLitre: 700 })).chargeBias).toBe("GENTLER");
    expect(choose(green({ densityGramsPerLitre: 800 })).chargeBias).toBe("STANDARD");
  });

  it("gives wetter green STRONGER early energy and drier green GENTLER", () => {
    expect(choose(green({ moisturePct: 11.4 })).earlyEnergyBias).toBe("STRONGER");
    expect(choose(green({ moisturePct: 9.5 })).earlyEnergyBias).toBe("GENTLER");
    expect(choose(green({ moisturePct: 10.5 })).earlyEnergyBias).toBe("STANDARD");
  });

  it("decides each axis from its own measurement and no other", () => {
    const a = choose(green({ densityGramsPerLitre: 845, moisturePct: 9.5 }));
    expect(a.chargeBias).toBe("STRONGER");
    expect(a.earlyEnergyBias).toBe("GENTLER");
  });
});

describe("mid-band and absent are the same bias for different reasons", () => {
  // Both come out STANDARD. They are not the same statement, and a review
  // years later has to be able to tell them apart.
  it("says which one it was, on the row", () => {
    const mid = choose(green({ densityGramsPerLitre: 800 }));
    const absent = choose(green({ densityGramsPerLitre: null }));

    expect(mid.chargeBias).toBe("STANDARD");
    expect(absent.chargeBias).toBe("STANDARD");

    expect(mid.chargeRows[0]).toMatchObject({ step: 0, band: "MID", detail: "800 g/L · mid band" });
    expect(absent.chargeRows[0]).toMatchObject({ step: 0, band: null, detail: "not recorded" });
  });

  it("does the same for moisture", () => {
    expect(choose(green({ moisturePct: null })).earlyEnergyBias).toBe("STANDARD");
    expect(choose(green({ moisturePct: null })).earlyEnergyRows[0]).toMatchObject({
      band: null,
      detail: "not recorded",
    });
  });

  it("never counts an absent measurement as a feature it used", () => {
    const absent = choose(green({ densityGramsPerLitre: null }));
    expect(absent.featuresUsed.map((f) => f.name)).not.toContain("densityGramsPerLitre");
    expect(absent.featuresUsed.map((f) => f.name)).toContain("moisturePct");
  });

  it("does not treat an absent measurement as mid-band anywhere", () => {
    expect(densityBand(null)).toBeNull();
    expect(densityBand(null)).not.toBe("MID");
  });
});

describe("process moves nothing in v1", () => {
  it("gives an identical decision for a washed and a natural coffee", () => {
    const washed = choose(green({ baseProcess: "WASHED" }));
    const natural = choose(green({ baseProcess: "NATURAL" }));

    expect(natural.chargeBias).toBe(washed.chargeBias);
    expect(natural.earlyEnergyBias).toBe(washed.earlyEnergyBias);
    expect(natural.chargeRows).toEqual(washed.chargeRows);
    expect(natural.earlyEnergyRows).toEqual(washed.earlyEnergyRows);
  });

  it("gives an identical decision whatever traits are recorded", () => {
    const bare = choose(green());
    const fermented = choose(
      green({ processingTraits: [{ type: "ANAEROBIC" }, { type: "EXTENDED_FERMENTATION" }] }),
    );
    expect(fermented.chargeBias).toBe(bare.chargeBias);
    expect(fermented.earlyEnergyBias).toBe(bare.earlyEnergyBias);
  });

  it("surfaces process as neutral context, claiming nothing", () => {
    const out = choose(green({ baseProcess: "NATURAL", processingTraits: [{ type: "ANAEROBIC" }] }));
    expect(out.context).toEqual([
      "Natural process — shown as context; no automatic adjustment in generic-v1.",
      "Anaerobic — no rule yet",
    ]);
    expect(JSON.stringify(out)).not.toMatch(/scorch/i);
  });
});

describe("what the decision records about its own inputs", () => {
  it("keeps the raw values it used, not just their names", () => {
    const out = choose(green({ densityGramsPerLitre: 845, moisturePct: 11.4 }));
    expect(out.featuresUsed).toEqual([
      { name: "densityGramsPerLitre", value: 845 },
      { name: "moisturePct", value: 11.4 },
    ]);
  });

  it("keeps the VALUE of a measurement it did not understand", () => {
    // Years later, deciding whether v2 should read water activity, the number
    // is what the review needs. Knowing only that the field existed is nearly
    // useless — and the roasts that recorded it are the evidence.
    const out = choose(green({ extra: [{ key: "waterActivity", value: 0.54 }] }));
    expect(out.featuresIgnored).toEqual([{ name: "waterActivity", value: 0.54 }]);
  });

  it("stamps its own id and version on every decision", () => {
    const out = choose(green());
    expect(out.heuristicId).toBe("generic-v1");
    expect(out.heuristicVersion).toBe(GENERIC_V1.version);
  });

  it("shows every row, including the ones contributing nothing", () => {
    const out = choose(green({ densityGramsPerLitre: 800 }));
    expect(out.chargeRows.length).toBeGreaterThan(0);
    expect(out.chargeRows.some((r) => r.step === 0)).toBe(true);
  });
});

describe("the voting policy travels with the heuristic", () => {
  // 3e must depend on the SELECTED heuristic's policy, not import generic-v1
  // constants directly — otherwise a second family silently inherits these.
  it("names which shortlist reasons grant a vote", () => {
    expect(votingPolicy.reasons).toEqual(["NEAREST_DENSITY", "NEAREST_MOISTURE"]);
  });

  it("says which measurement each axis is judged on", () => {
    expect(votingPolicy.charge.measurement).toBe("densityGramsPerLitre");
    expect(votingPolicy.earlyEnergy.measurement).toBe("moisturePct");
  });

  it("uses the SAME band function the bias decision used", () => {
    expect(votingPolicy.charge.band).toBe(densityBand);
    expect(votingPolicy.earlyEnergy.band).toBe(moistureBand);
  });

  it("gates a vote on sharing the target's band for that axis", () => {
    expect(votingPolicy.charge.eligible(845, 876)).toBe(true);   // both HIGH
    expect(votingPolicy.charge.eligible(845, 806)).toBe(false);  // HIGH vs MID
    expect(votingPolicy.earlyEnergy.eligible(11.4, 11.2)).toBe(true);
    expect(votingPolicy.earlyEnergy.eligible(11.4, 10.2)).toBe(false);
  });

  it("gives no vote when either side never recorded that measurement", () => {
    expect(votingPolicy.charge.eligible(null, 876)).toBe(false);
    expect(votingPolicy.charge.eligible(845, null)).toBe(false);
    expect(votingPolicy.charge.eligible(null, null)).toBe(false);
  });
});
