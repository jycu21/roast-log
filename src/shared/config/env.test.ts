import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * §9: "VITE_GRAPHQL_URL is validated at startup and fails loudly if missing."
 *
 * Loudly is the whole point. A missing URL that surfaces three screens later as
 * a network error costs an hour; one that throws on module load costs a
 * refresh. Each case re-imports the module under a stubbed environment, since
 * the check runs once at import time.
 */

const loadEnv = async () => {
  vi.resetModules();
  return import("./env");
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("frontend environment", () => {
  it("accepts a valid URL", async () => {
    vi.stubEnv("VITE_GRAPHQL_URL", "https://api.example.com/graphql");
    const { env } = await loadEnv();
    expect(env.VITE_GRAPHQL_URL).toBe("https://api.example.com/graphql");
  });

  it("throws when the URL is missing", async () => {
    vi.stubEnv("VITE_GRAPHQL_URL", undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadEnv()).rejects.toThrow(
      "Frontend environment configuration is invalid",
    );
  });

  it("throws when the URL is not a URL", async () => {
    vi.stubEnv("VITE_GRAPHQL_URL", "localhost:4000");
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadEnv()).rejects.toThrow(
      "Frontend environment configuration is invalid",
    );
  });

  it("logs what was wrong, not just that something was", async () => {
    vi.stubEnv("VITE_GRAPHQL_URL", "");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadEnv()).rejects.toThrow();

    expect(spy).toHaveBeenCalledWith(
      "Invalid frontend environment",
      expect.objectContaining({
        fieldErrors: expect.objectContaining({
          VITE_GRAPHQL_URL: expect.any(Array),
        }),
      }),
    );
  });

  /**
   * The default decides whether a morning's roasts are real.
   *
   * REST is served by the local SQLite-backed API unless somebody explicitly
   * asks for the full mock, so the failure mode this guards is a flag that
   * quietly turns the whole app back into memory.
   */
  it("mocks GraphQL only unless the full mock is explicitly asked for", async () => {
    vi.stubEnv("VITE_GRAPHQL_URL", "https://api.example.com/graphql");
    vi.stubEnv("VITE_USE_MOCK_API", undefined);
    expect((await loadEnv()).mockApiMode).toBe("GRAPHQL_ONLY");

    // Anything short of an explicit yes keeps REST real.
    for (const value of ["false", "1", "yes", ""]) {
      vi.stubEnv("VITE_USE_MOCK_API", value);
      expect((await loadEnv()).mockApiMode).toBe("GRAPHQL_ONLY");
    }

    vi.stubEnv("VITE_USE_MOCK_API", "true");
    expect((await loadEnv()).mockApiMode).toBe("ALL");
  });
});
