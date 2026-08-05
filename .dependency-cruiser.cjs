/**
 * Boundary rules — scaffold §2.
 *
 *   routes/    may import from features/, entities/, shared/
 *   features/  may import from entities/, shared/ — never from another feature
 *   entities/  may import from shared/ (and each other — see note)
 *   shared/    imports nothing from the above
 *   gql/       reachable only from features/<x>/graphql/
 *
 * NOTE — one deliberate relaxation of §2. The scaffold says "entities/ may
 * import from shared/ only", which would forbid entities/roast importing
 * entities/measurement. But §2 also places `measurement/  # temps, weights,
 * durations + formatting` inside entities/ precisely as a shared domain
 * vocabulary, so a literal reading makes that directory unusable. Entity ->
 * entity is allowed here; entity -> feature and entity -> route stay forbidden,
 * which is the part that actually keeps the graph acyclic.
 *
 * src/test/ is deliberately outside the layering — fixtures and MSW handlers
 * reach wherever they need to.
 */
module.exports = {
  forbidden: [
    {
      name: "no-cross-feature",
      severity: "error",
      comment:
        "A feature may never import from another feature. Promote the shared " +
        "part to entities/ or shared/ instead — but only once there is a " +
        "second real use (§8).",
      from: { path: "^src/features/([^/]+)/" },
      to: { path: "^src/features/([^/]+)/", pathNot: "^src/features/$1/" },
    },
    {
      name: "features-not-upward",
      severity: "error",
      comment: "features/ must not import from routes/.",
      from: { path: "^src/features/" },
      to: { path: "^src/routes/" },
    },
    {
      name: "entities-not-upward",
      severity: "error",
      comment: "entities/ must not import from features/ or routes/.",
      from: { path: "^src/entities/" },
      to: { path: "^src/(features|routes)/" },
    },
    {
      name: "shared-imports-nothing-above",
      severity: "error",
      comment:
        "shared/ is the bottom of the graph. It must not import from " +
        "entities/, features/ or routes/.",
      from: { path: "^src/shared/" },
      to: { path: "^src/(entities|features|routes)/" },
    },
    {
      name: "gql-only-from-feature-graphql",
      severity: "error",
      comment:
        "Generated documents are feature-owned. Components import their " +
        "feature's graphql/ module, never src/gql/ internals.",
      from: { pathNot: "^src/(features/[^/]+/graphql|gql|test)/" },
      to: { path: "^src/gql/" },
    },
    {
      name: "no-circular",
      severity: "error",
      comment: "Circular imports.",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-orphans",
      severity: "warn",
      comment: "Unreachable module — probably dead code.",
      from: {
        orphan: true,
        pathNot: [
          "(^|/)\\.[^/]+\\.(js|cjs|mjs|ts|json)$",
          "\\.d\\.ts$",
          "(^|/)tsconfig\\.json$",
          "^src/routeTree\\.gen\\.ts$",
          "^src/vite-env\\.d\\.ts$",
        ],
      },
      to: {},
    },
    {
      name: "no-node-builtins-in-bundle",
      severity: "error",
      comment:
        "Browser code must not import a Node builtin. tsconfig.app.json " +
        "includes @types/node so src/test can shell out; this rule is what " +
        "stops that convenience leaking into the bundle.",
      from: { path: "^src/", pathNot: "^src/test/|\\.(test|spec)\\.(ts|tsx)$" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "not-to-dev-dep",
      severity: "error",
      comment: "Application code must not import a devDependency.",
      from: { path: "^src/", pathNot: "\\.(test|spec)\\.(ts|tsx)$|^src/test/" },
      to: { dependencyTypes: ["npm-dev"], dependencyTypesNot: ["type-only"] },
    },
  ],
  options: {
    // Generated code is not traversed INTO, but it is still recorded as a
    // dependency — `exclude` would drop those edges entirely and quietly
    // disable the gql-only-from-feature-graphql rule below.
    doNotFollow: { path: "node_modules|^src/gql/" },
    tsConfig: { fileName: "tsconfig.app.json" },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "types"],
      extensions: [".ts", ".tsx", ".js", ".jsx"],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
