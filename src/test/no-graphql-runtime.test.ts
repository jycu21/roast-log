import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const sourceFiles = (root: string, includeTestRuntime = false) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((entry) => `${root}/${entry}`)
    .filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        // boundaries.test.ts writes and deletes __probe__ files while tests run.
        !file.includes("__probe__") &&
        existsSync(file) &&
        !/\.test\.tsx?$/.test(file) &&
        (includeTestRuntime || !file.startsWith("src/test/")),
    );

const production = [...sourceFiles("src"), ...sourceFiles("api")];
const source = (file: string) => readFileSync(file, "utf8");

describe("the application has no GraphQL runtime", () => {
  it("has no schema, generated documents, feature operations, or Apollo setup", () => {
    for (const path of [
      "schema.graphql",
      "codegen.ts",
      "src/gql",
      "src/shared/apollo",
      "src/features/roasters/graphql",
      "src/features/roasts/graphql",
      "src/features/cupping/graphql",
      "src/features/green-lots/graphql",
      "src/features/worklist/graphql",
    ])
      expect(existsSync(path), path).toBe(false);
  });

  it("keeps runtime source free of removed clients, documents, and hooks", () => {
    const forbidden = [
      /from\s+["']@apollo\/client/,
      /from\s+["'][^"']*\/gql(?:\/|["'])/,
      /\bApolloProvider\b/,
      /\buse(?:Lazy)?Query\s*\(/,
      /\buseMutation\s*\(/,
      /\bgql\s*`/,
      /\bgraphql\s*`/,
    ];
    const offenders = production.filter((file) =>
      forbidden.some((pattern) => pattern.test(source(file))),
    );
    expect(offenders).toEqual([]);
  });

  it("has no GraphQL package, codegen script, build dependency, or MSW handler", () => {
    const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const packages = {
      ...manifest.dependencies,
      ...manifest.devDependencies,
    };
    expect(packages).not.toHaveProperty("@apollo/client");
    expect(packages).not.toHaveProperty("graphql");
    expect(Object.keys(packages).filter((name) => name.startsWith("@graphql-codegen/")))
      .toEqual([]);
    expect(Object.keys(manifest.scripts).filter((name) => name.startsWith("codegen")))
      .toEqual([]);

    const buildFiles = [
      "package.json",
      "tsconfig.json",
      "tsconfig.app.json",
      "tsconfig.node.json",
      "vite.config.ts",
      "vite.config.api.ts",
      ".dependency-cruiser.cjs",
    ];
    for (const file of buildFiles)
      expect(source(file)).not.toMatch(/schema\.graphql|src\/gql|graphql-codegen/);

    const mockFiles = sourceFiles("src/test", true);
    expect(mockFiles.length).toBeGreaterThan(3);
    const mockOffenders = mockFiles.filter((file) =>
      /from\s+["']graphql["']|\bgraphql\.(query|mutation|operation)\s*\(/.test(
        source(file),
      ),
    );
    expect(mockOffenders).toEqual([]);
  });
});
