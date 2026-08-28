import { createRoastLogServer } from "./server";

/**
 * The API, standalone.
 *
 * `pnpm dev` mounts the same composition root inside Vite's dev server, so the
 * roaster runs one command. This entry exists for the other two cases: running
 * the API without the client, and proving in a test that a real process can be
 * stopped and a new one started against the same data.
 *
 * IT FAILS LOUDLY. If SQLite or the artifact directory cannot be opened the
 * process exits non-zero with the reason — there is no degraded mode, because a
 * roast log that accepts a roast it cannot store is worse than one that will
 * not start.
 */

const port = Number(process.env.ROAST_LOG_PORT ?? 8787);

let service;
try {
  service = createRoastLogServer();
  await service.listen(port);
} catch (error) {
  console.error("[roast-log] the API could not start:", error);
  process.exit(1);
}

console.log(
  [
    `[roast-log] API listening on http://127.0.0.1:${service.port}`,
    `[roast-log] data     ${service.app.paths.dataDir}`,
    `[roast-log] database ${service.app.paths.databasePath}`,
    `[roast-log] artifacts ${service.app.paths.artifactRoot}`,
  ].join("\n"),
);

const stop = (signal: string) => {
  console.log(`[roast-log] ${signal} — closing the database.`);
  void service.close().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error("[roast-log] shutdown failed", error);
      process.exit(1);
    },
  );
};

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
