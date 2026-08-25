import { describe, expect, it } from "vitest";

import {
  NUMBER_SOURCE_LABEL,
  sourced,
  weakestSource,
} from "./number-source";

describe("number source", () => {
  it("says where a value came from in words, never enum names", () => {
    expect(NUMBER_SOURCE_LABEL.STARTING_GUESS).toBe(
      "Starting guess · not yet confirmed on this machine",
    );
  });

  it("takes the weakest source when a value is worked out from others", () => {
    expect(weakestSource(["MEASURED", "STARTING_GUESS"])).toBe("STARTING_GUESS");
    expect(weakestSource(["MEASURED", "MACHINE_DEFAULT"])).toBe("CALCULATED");
  });

  it("keeps a value and its source together", () => {
    expect(sourced(211, "STARTING_GUESS")).toEqual({
      value: 211,
      source: "STARTING_GUESS",
    });
  });
});
