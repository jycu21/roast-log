/**
 * Mocking is opt-in. The default browser runtime registers no request handlers,
 * so every `/api` request reaches the local SQLite-backed HTTP application.
 */
export type MockApiMode = "OFF" | "ALL";

export const mockApiMode: MockApiMode =
  import.meta.env.VITE_USE_MOCK_API === "true" ? "ALL" : "OFF";
