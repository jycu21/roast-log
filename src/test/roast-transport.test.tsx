import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";

/**
 * The roast system's transport, asserted at the seam that matters.
 *
 * Codex retired the roast GraphQL operations; these prove the UI did not keep a
 * private path back to them, and that the screens do not reconstruct on the
 * client what the REST projections already carry.
 */

describe("no roast GraphQL remains in production code", () => {
  /**
   * The meaningful assertion is not "does the schema mention roasts" — it does,
   * and the file is still the contract for cupping, lots and roasters. It is
   * whether any SHIPPED SCREEN still executes a retired roast operation.
   */
  const productionFiles = execSync(
    "git ls-files 'src/**/*.ts' 'src/**/*.tsx'",
    { cwd: process.cwd(), encoding: "utf8" },
  )
    .split("\n")
    .filter(
      (file) =>
        file &&
        !file.startsWith("src/test/") &&
        !file.endsWith(".test.ts") &&
        !file.endsWith(".test.tsx") &&
        // `git ls-files` still lists a tracked file that has been deleted on
        // disk — which is exactly what happened to the roast GraphQL module.
        existsSync(file),
    );

  const RETIRED = [
    "RoastDetailQuery",
    "RoastListQuery",
    "RoastEntryOptionsQuery",
    "RoastEditOptionsQuery",
    "RoastSiblingsQuery",
    "LogRoastMutation",
    "SaveRoastPlanMutation",
    "UpdateRoastMutation",
    "SetRoastExecutionMutation",
  ];

  it("executes none of the retired roast operations", () => {
    const offenders: string[] = [];
    for (const file of productionFiles) {
      const source = readFileSync(file, "utf8");
      for (const operation of RETIRED)
        if (source.includes(operation)) offenders.push(`${file} → ${operation}`);
    }
    expect(offenders).toEqual([]);
  });

  it("has no roast GraphQL module left to import", () => {
    // Stronger than "nobody calls it": the operations no longer exist.
    expect(existsSync("src/features/roasts/graphql/roasts.graphql.ts")).toBe(
      false,
    );
  });

  it("keeps Apollo out of every roast screen", () => {
    const roastScreens = productionFiles.filter(
      (file) =>
        file.startsWith("src/features/roasts/") ||
        file.startsWith("src/routes/roasts/"),
    );
    expect(roastScreens.length).toBeGreaterThan(10);

    const offenders = roastScreens.filter((file) =>
      /@apollo\/client/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("adds no REST → GraphQL fallback", () => {
    // The failure shape this guards: `catch { return useQuery(...) }`.
    for (const file of productionFiles.filter((f) =>
      f.startsWith("src/features/roasts/"),
    )) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/catch[\s\S]{0,120}useQuery/);
      expect(source).not.toMatch(/fallback[\s\S]{0,40}graphql/i);
    }
  });
});
