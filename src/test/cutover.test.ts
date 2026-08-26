import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { ResolvePlanRequestSchema } from "../shared/api/contracts";

/**
 * PROOF THE OLD PLANNING PATH IS GONE, not merely undocumented.
 *
 * The engine can be perfect and the product still plan through the old one.
 * These assertions are about the repository, because that is the only place the
 * question can actually be answered.
 */
describe("the heat-tolerance path is dead", () => {
  const sourceFiles = execSync(
    "git ls-files 'src/**/*.ts' 'src/**/*.tsx' 'schema.graphql'",
    { cwd: process.cwd(), encoding: "utf8" },
  )
    .split("\n")
    // This file names the very patterns it forbids, so it would match itself
    // once committed. src/gql is generated from schema.graphql and cannot
    // reintroduce a concept the schema no longer has.
    .filter((f) => f && !f.startsWith("src/gql/") && f !== "src/test/cutover.test.ts");

  const hits = (pattern: RegExp) =>
    sourceFiles.filter((f) => pattern.test(readFileSync(f, "utf8")));

  it("has no heat-tolerance field, type, table or module left", () => {
    expect(hits(/heatTolerance|toleranceConfidence|HEAT_TOLERANCE|HeatTolerance/)).toEqual([]);
  });

  it("has no Confidence rating on a green lot", () => {
    expect(hits(/toleranceConfidence|ConfidenceValue/)).toEqual([]);
  });

  it("keeps no fallback that plans without a batch profile", () => {
    // The failure mode this guards: `profile ? resolvePlan(...) : planDefaults(tolerance)`.
    // If a profile or rule is missing the app has honest product states for it,
    // and the old path must not survive as a hidden default.
    expect(hits(/planDefaults\(\s*"(HIGH|MEDIUM|LOW)"/)).toEqual([]);
  });

  it("asks the schema for a charge bias, not a tolerance", () => {
    const schema = readFileSync("schema.graphql", "utf8");
    expect(schema).toMatch(/chargeBias: Bias!/);
    expect(schema).not.toMatch(/HeatTolerance/);
  });

  it("keys every roast's evidence and every plan request to a batch profile", () => {
    const schema = readFileSync("schema.graphql", "utf8");
    expect(schema).toMatch(/machineBatchProfileId: ID/);
    expect(ResolvePlanRequestSchema.safeParse({
      greenLotId: "lot-1",
      cupGoal: "OMNI",
    }).success).toBe(false);
    expect(ResolvePlanRequestSchema.parse({
      machineBatchProfileId: "machine-a:600",
      greenLotId: "lot-1",
      cupGoal: "OMNI",
    }).machineBatchProfileId).toBe("machine-a:600");
  });
});
