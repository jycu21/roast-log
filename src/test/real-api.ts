import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { http } from "msw";
import { afterEach, beforeEach } from "vitest";
import { createRoastLogApp, type RoastLogApp } from "../../api/app";
import { server } from "./server";

/**
 * Answers the component's API calls with the real Node handlers on a fresh
 * SQLite database per test, so new screens need no mock copy of the backend.
 */
export function withRealApi(): { app: () => RoastLogApp } {
  let app: RoastLogApp | null = null;
  let directory: string | null = null;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "roast-log-ui-"));
    const current = createRoastLogApp({ dataDir: directory });
    app = current;
    server.use(http.all("*/api/*", ({ request }) => current.handle(request)));
  });

  afterEach(() => {
    app?.close();
    if (directory) rmSync(directory, { recursive: true, force: true });
    app = null;
    directory = null;
  });

  return {
    app: () => {
      if (!app) throw new Error("withRealApi: no app outside a test.");
      return app;
    },
  };
}
