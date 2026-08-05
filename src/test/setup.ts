import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll } from "vitest";
import { cleanup } from "@testing-library/react";
import { server } from "./server";
import { resetDb } from "./db";

// `error` rather than `warn`: an unhandled request means a component asked for
// something the mock does not model, and a silent empty response is far more
// expensive to debug than a loud failure.
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));

afterEach(() => {
  cleanup();
  server.resetHandlers();
  // Mutating tests share one in-memory store; reset it or test order matters.
  resetDb();
});

afterAll(() => server.close());
