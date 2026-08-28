import { afterEach, describe, expect, it, vi } from "vitest";

const loadEnv = async () => {
  vi.resetModules();
  return import("./env");
};

afterEach(() => vi.unstubAllEnvs());

describe("frontend mock mode", () => {
  it("registers no mocks by default", async () => {
    vi.stubEnv("VITE_USE_MOCK_API", undefined);
    expect((await loadEnv()).mockApiMode).toBe("OFF");

    for (const value of ["false", "1", "yes", ""]) {
      vi.stubEnv("VITE_USE_MOCK_API", value);
      expect((await loadEnv()).mockApiMode).toBe("OFF");
    }
  });

  it("enables the complete REST mock only by explicit opt-in", async () => {
    vi.stubEnv("VITE_USE_MOCK_API", "true");
    expect((await loadEnv()).mockApiMode).toBe("ALL");
  });
});
