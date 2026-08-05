import type { CodegenConfig } from "@graphql-codegen/cli";

// Falls back to the checked-in SDL so codegen runs with no API on localhost.
// Point GRAPHQL_SCHEMA_URL at a live endpoint once one exists.
const config: CodegenConfig = {
  schema: process.env.GRAPHQL_SCHEMA_URL ?? "./schema.graphql",
  documents: ["src/**/*.{ts,tsx}", "!src/gql/**/*"],
  ignoreNoDocuments: true,
  config: {
    // Custom scalars are ISO strings over the wire. Left as `any` they poison
    // every field that touches a date.
    scalars: {
      Date: "string",
      DateTime: "string",
    },
    // tsconfig has verbatimModuleSyntax; without this the generated files
    // emit value imports for types and fail typecheck. src/gql is never
    // hand-edited, so it has to come out correct from codegen.
    useTypeImports: true,
  },
  generates: {
    "./src/gql/": {
      preset: "client",
      presetConfig: {
        // Fragment masking off. It is a real feature, but it forces a
        // `useFragment` call at every consumer and turns a plain cache-update
        // callback into an unmasking exercise. The scaffold's stated
        // preference is less machinery (§3), and these components are ports of
        // a design that reads its data directly.
        fragmentMasking: false,
      },
    },
  },
};

export default config;
