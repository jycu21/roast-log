import { describe, expect, it } from "vitest";
import type { RoastSummary } from "../../../shared/api/contracts";
import { cuppingList } from "./cupping-list";

const roast = (number: string, roastDate: string, cuppedOn: string | null) => ({ id: number, number, roastDate, cuppedOn }) as RoastSummary;

describe("cuppingList", () => {
  it("puts roasts still to cup first, newest roast first in each group", () => {
    const { waiting, cupped } = cuppingList([
      roast("R-001", "2026-11-01", "2026-11-08"),
      roast("R-002", "2026-11-14", null),
      roast("R-003", "2026-11-14", null),
      roast("R-004", "2026-11-20", "2026-11-27"),
      roast("R-005", "2026-11-10", null),
    ]);
    expect(waiting.map((r) => r.number)).toEqual(["R-003", "R-002", "R-005"]);
    expect(cupped.map((r) => r.number)).toEqual(["R-004", "R-001"]);
  });
});
