import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll } from "vitest";
import { cleanup } from "@testing-library/react";
import { server } from "./server";
import { resetDb } from "./db";

// `error` rather than `warn`: an unhandled request means a component asked for
// something the mock does not model, and a silent empty response is far more
// expensive to debug than a loud failure.
//
// The one exemption is a real socket. The runtime tests start the actual local
// API on 127.0.0.1 and talk to it over HTTP — the mock has no business
// answering those, and must not fail them either.
beforeAll(() =>
  server.listen({
    onUnhandledRequest: (request, print) => {
      if (new URL(request.url).hostname === "127.0.0.1") return;
      print.error();
    },
  }),
);

afterEach(() => {
  cleanup();
  localStorage.clear();
  server.resetHandlers();
  // Mutating tests share one in-memory store; reset it or test order matters.
  resetDb();
});

afterAll(() => server.close());
