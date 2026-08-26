import { describe, expect, it } from "vitest";

import { classifyProcess } from "./process-classification";

describe("two independent dimensions", () => {
  it("splits an anaerobic natural across both", () => {
    expect(classifyProcess("Anaerobic Natural")).toEqual({
      baseProcess: "NATURAL",
      processingTraits: [{ type: "ANAEROBIC" }],
    });
  });

  it("keeps an anaerobic washed with the washed coffees", () => {
    // One flat "Anaerobic" bucket would file these two together, and they do
    // not behave alike in the drum.
    expect(classifyProcess("Anaerobic Washed").baseProcess).toBe("WASHED");
    expect(classifyProcess("Anaerobic Natural").baseProcess).toBe("NATURAL");
  });

  it("leaves a bare Anaerobic without a base process", () => {
    expect(classifyProcess("Anaerobic")).toEqual({
      baseProcess: "UNKNOWN_OTHER",
      processingTraits: [{ type: "ANAEROBIC" }],
    });
  });

  it("does not claim a plain natural was conventionally fermented", () => {
    // An empty list means NOTHING WAS STATED. Recording "conventional" would
    // assert a fact nobody entered, in a field nobody would think to check.
    expect(classifyProcess("Natural")).toEqual({
      baseProcess: "NATURAL",
      processingTraits: [],
    });
  });

  it("recognises the honey and wet-hulled families", () => {
    expect(classifyProcess("Red honey").baseProcess).toBe("HONEY_PULPED_NATURAL");
    expect(classifyProcess("Pulped natural").baseProcess).toBe("HONEY_PULPED_NATURAL");
    expect(classifyProcess("Wet-hulled").baseProcess).toBe("WET_HULLED");
    expect(classifyProcess("Giling basah").baseProcess).toBe("WET_HULLED");
  });

  it("classifies blank and unrecognised text as unknown, with no traits", () => {
    expect(classifyProcess("")).toEqual({ baseProcess: "UNKNOWN_OTHER", processingTraits: [] });
    expect(classifyProcess("Experimental")).toEqual({
      baseProcess: "UNKNOWN_OTHER",
      processingTraits: [],
    });
  });
});

describe("a method nobody has named yet", () => {
  it("stores it without a schema change", () => {
    expect(classifyProcess("72 h xyz-pressure enzymatic fermentation")).toEqual({
      baseProcess: "UNKNOWN_OTHER",
      processingTraits: [
        { type: "EXTENDED_FERMENTATION", label: "72 h" },
        { type: "OTHER", label: "72 h xyz-pressure enzymatic fermentation" },
      ],
    });
  });

  it("recognises several traits at once", () => {
    const out = classifyProcess("Carbonic maceration, yeast inoculated natural");
    expect(out.baseProcess).toBe("NATURAL");
    expect(out.processingTraits.map((t) => t.type)).toEqual([
      "CARBONIC_MACERATION",
      "YEAST_INOCULATED",
    ]);
  });

  it("does not add an OTHER trait when it understood the text", () => {
    expect(classifyProcess("Anaerobic Natural").processingTraits.map((t) => t.type))
      .not.toContain("OTHER");
  });

  it("finds decaf wherever it sits in the string", () => {
    expect(classifyProcess("Washed decaf").processingTraits).toEqual([{ type: "DECAF" }]);
  });
});
