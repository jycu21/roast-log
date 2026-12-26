import { describe, expect, it } from "vitest";
import { routeOwner } from "./routes";

describe("routeOwner", () => {
  it.each([
    ["/api/health", "health"],
    ["/api/tasting-notes", "cupping"],
    ["/api/roasts/r-1/cupping", "cupping"],
    ["/api/worklist", "worklist"],
    ["/api/roasts/r-1/events", "events"],
    ["/api/roasts/r-1/events/e-1", "events"],
    ["/api/roasts/r-1/review", "review"],
    ["/api/roasts/r-1/review/execution", "review"],
    ["/api/roasts/r-1/colour", "review"],
    ["/api/roasts/r-1/taste", "review"],
    ["/api/roasts/r-1/source", "review"],
    ["/api/roasts/r-1/attachments", "review"],
    ["/api/attachments/a-1/content", "review"],
    ["/api/work-items", "review"],
    ["/api/comparisons", "review"],
    ["/api/experiments", "review"],
    ["/api/experiments/x-1/conclusion", "review"],
    ["/api/machines", "catalogue"],
    ["/api/machines/m-1", "catalogue"],
    ["/api/machines/m-1/profiles", "catalogue"],
    ["/api/profiles/p-1", "catalogue"],
    ["/api/profiles/p-1/calibrations", "catalogue"],
    ["/api/plans/starting-points", "catalogue"],
    ["/api/lots", "lots"],
    ["/api/lots/l-1", "lots"],
    ["/api/roasters", "roasters"],
    ["/api/green-lots", "greenLots"],
    ["/api/green-lots/lot-1", "greenLots"],
    ["/api/plans", "roastBook"],
    ["/api/plans/plan-1", "roastBook"],
    ["/api/roast-records", "roastBook"],
    ["/api/roast-records/roast-1", "roastBook"],
    ["/api/roast-records/roast-1/cupping", "roastBook"],
    ["/api/roast-records/roast-1/cupping-draft", "roastBook"],
    ["/api/roast-records/roast-1/cupping-queue", "roastBook"],
    ["/api/roast-records/roast-1/next-roast", "roastBook"],
    ["/api/roast-records/roast-1/profile", "roastBook"],
    ["/api/lot-profiles", "roastBook"],
    ["/api/roasters/m-1", "roasters"],
    ["/api/roasters/m-1/controls", "roasters"],
    ["/api/roasters/m-1/sizes/750", "roasters"],
    ["/api/roasters/m-1/default-size", "roasters"],
  ])("sends %s to %s", (path, owner) => {
    expect(routeOwner(path)).toBe(owner);
  });

  it.each([
    "/api",
    "/api/nope",
    "/api/roasts",
    "/api/roasts/r-1",
    "/api/roasts/context",
    "/api/lots/l-1/profiles",
    "/api/roasts/r-1/unknown",
    "/api/roasts/r-1/events/e-1/extra",
    "/api/machines/m-1/profiles/p-1",
    "/api/health/extra",
    "/api/roasters/m-1/sizes",
    "/api/green-lots/lot-1/roasts",
    "/api/roast-records/roast-1/events",
    "/api/plans/plan-1/record",
    "/api/roasters/m-1/sizes/big",
    "/api/roasters/m-1/sizes/833.33",
  ])("owns nothing at %s", (path) => {
    expect(routeOwner(path)).toBeNull();
  });
});
