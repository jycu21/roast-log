import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";

/**
 * PROOF THE MOCK IS NOT THE RUNTIME.
 *
 * The mock API is excellent test infrastructure and a catastrophic authority:
 * it answers instantly, looks exactly like the real thing, and forgets
 * everything when the tab closes. The failure this file exists to prevent is
 * not "MSW is wrong" — it is a roaster logging a morning's work into memory.
 *
 * These are repository assertions, because that is the only place the question
 * can actually be answered. A runtime that imports the mock's store is a
 * runtime backed by the mock, whatever the architecture diagram says.
 */

const tracked = (pattern: string) =>
  execSync(`git ls-files ${pattern}`, { cwd: process.cwd(), encoding: "utf8" })
    .split("\n")
    .filter((file) => file && existsSync(file));

/**
 * Everything that ships or serves: the app, minus its tests and fixtures.
 *
 * The server half is walked rather than listed by git — it is new, and a rule
 * that silently stops covering unstaged files is a rule that stops working
 * exactly when somebody is adding something.
 */
const runtimeFiles = [
  ...tracked("'src/**/*.ts' 'src/**/*.tsx'").filter(
    (file) =>
      !file.startsWith("src/test/") &&
      !file.startsWith("src/gql/") &&
      !/\.test\.(ts|tsx)$/.test(file),
  ),
  ...readdirSync("api", { recursive: true, encoding: "utf8" })
    .map((entry) => `api/${entry}`)
    .filter((file) => /\.ts$/.test(file) && !/\.test\.ts$/.test(file)),
];

const source = (file: string) => readFileSync(file, "utf8");

describe("production and runtime code owns no test authority", () => {
  it("has runtime files to check at all", () => {
    // A filter that quietly matches nothing would make every assertion below
    // pass forever.
    expect(runtimeFiles.length).toBeGreaterThan(40);
    expect(runtimeFiles).toContain("api/app.ts");
    expect(runtimeFiles).toContain("src/shared/api/client.ts");
  });

  it("imports neither the mock store nor its REST handlers", () => {
    const offenders = runtimeFiles.filter((file) =>
      /from\s+["'][^"']*test\/(db|handlers|seed|server)["']/.test(source(file)),
    );
    expect(offenders).toEqual([]);
  });

  it("never reaches for the in-memory artifact store", () => {
    // The real one writes bytes to a directory. The mock one is a Map, and a
    // Map that has been mistaken for durable storage is an artifact that no
    // longer exists.
    const offenders = runtimeFiles.filter((file) =>
      /\bmockArtifactStore\b/.test(source(file)),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps msw out of everything but the mock itself", () => {
    const offenders = runtimeFiles.filter((file) => /from\s+["']msw/.test(source(file)));
    expect(offenders).toEqual([]);
  });

  it("starts the mock from one dev-only place, and never for /api by default", () => {
    // main.tsx may reach the mock — it is what boots it in development — but
    // only behind an import.meta.env.DEV guard, and only in the mode that
    // leaves REST alone.
    const entry = source("src/main.tsx");
    expect(entry).toMatch(/import\.meta\.env\.DEV/);
    expect(entry).toMatch(/await import\("\.\/test\/browser"\)/);
    expect(entry).not.toMatch(/from\s+["']\.\/test\//);

    // And the mode itself: GraphQL only, unless somebody explicitly opts in.
    const env = source("src/shared/config/env.ts");
    expect(env).toMatch(/VITE_USE_MOCK_API === "true" \? "ALL" : "GRAPHQL_ONLY"/);
    expect(source("src/test/browser.ts")).toMatch(
      /mode === "ALL" \? handlers : \[graphqlHandler\]/,
    );
  });

  it("has no REST-to-mock fallback anywhere", () => {
    // The failure shape: `catch { return mockSomething() }`. A failing API must
    // look like a failing API.
    for (const file of runtimeFiles) {
      const text = source(file);
      expect(text).not.toMatch(/catch[\s\S]{0,120}(startMockApi|mockArtifactStore|restHandlers)/);
      expect(text).not.toMatch(/fallback[\s\S]{0,40}mock/i);
    }
  });

  it("gives the runtime exactly one composition root", () => {
    // Repositories constructed anywhere else would be a second authority: two
    // connections, two artifact roots, or a route quietly opening its own.
    const constructors =
      /new (SqliteCoreRoastRepository|SqliteRoastEventRepository|SqliteEmpiricalRepository|SqliteProfileRepository|FilesystemArtifactStore)\(/;
    const offenders = runtimeFiles.filter(
      (file) => file !== "api/app.ts" && constructors.test(source(file)),
    );
    expect(offenders).toEqual([]);
  });
});
