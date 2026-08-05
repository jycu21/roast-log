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
 * MSW stands in for the API in dev and in component tests. It is not a
 * substitute for a real backend and it is not security for anything deployed
 * (§3, §11).
 */
export const useMockApi = import.meta.env.VITE_USE_MOCK_API !== "false";
