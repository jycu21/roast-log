import { z } from "zod";

// Zod 4 — z.url() rejects malformed URLs outright. On Zod 3 this is
// z.string().url(); see scaffold §11.
//
// The protocol constraint is load-bearing: bare `z.url()` accepts
// "localhost:4000", parsing "localhost:" as the scheme. That sails through
// validation and then fails at the first fetch — precisely the three-screens-
// later failure this file exists to prevent.
const schema = z.object({
  VITE_GRAPHQL_URL: z.url({ protocol: /^https?$/ }),
});

const result = schema.safeParse(import.meta.env);

if (!result.success) {
  console.error("Invalid frontend environment", z.flattenError(result.error));
  throw new Error("Frontend environment configuration is invalid");
}

export const env = result.data;

/**
 * How much of the API the browser mocks.
 *
 * REST IS REAL BY DEFAULT, and that default is the whole point of this
 * setting's shape. `/api` is served by the local SQLite-backed service, so a
 * roast logged in development is a roast that is still there tomorrow. MSW is
 * test and mock infrastructure; it is not an authority for real roast data and
 * must never quietly become one.
 *
 *   GRAPHQL_ONLY  the default. REST is real. The screens that have not been
 *                 migrated off GraphQL yet — roasters and the Todo board's
 *                 current-work/attention views — are still mocked and are NOT
 *                 durable. Deferred work itself is REST and durable.
 *   ALL           opt in with VITE_USE_MOCK_API=true. Nothing is durable; for
 *                 working on the UI with no backend running.
 *
 * There is deliberately no "real, and fall back to the mock if it fails" mode.
 * A failing API must look like a failing API.
 */
export type MockApiMode = "GRAPHQL_ONLY" | "ALL";

export const mockApiMode: MockApiMode =
  import.meta.env.VITE_USE_MOCK_API === "true" ? "ALL" : "GRAPHQL_ONLY";
