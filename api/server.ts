import { createServer, type Server } from "node:http";

import { createRoastLogApp, type RoastLogApp, type RoastLogAppOptions } from "./app";
import { toWebRequest, writeWebResponse } from "./http/node-adapter";

/**
 * The real local HTTP service.
 *
 * Node's own `http` server: the composition root already speaks
 * `Request → Response`, so a framework would add a dependency, a routing
 * dialect and a second place for middleware to live, in exchange for nothing
 * this needs. It is one machine, one operator, one process, beside a roaster.
 *
 * Everything not under `/api` is refused rather than guessed at. This service
 * serves the API; Vite serves the client in development, and the client is a
 * static bundle anywhere else.
 */

export interface RoastLogServer {
  server: Server;
  app: RoastLogApp;
  /** The port actually bound — a test asks for 0 and gets a free one. */
  port: number;
  listen: (port: number) => Promise<number>;
  close: () => Promise<void>;
}

export const createRoastLogServer = (
  options: RoastLogAppOptions = {},
): RoastLogServer => {
  const app = createRoastLogApp(options);

  const server = createServer((message, target) => {
    void (async () => {
      try {
        const request = await toWebRequest(message);
        if (!new URL(request.url).pathname.startsWith("/api")) {
          target.statusCode = 404;
          target.setHeader("content-type", "application/json");
          target.end(
            JSON.stringify({
              error: { code: "NOT_FOUND", message: "This service serves /api only." },
            }),
          );
          return;
        }
        await writeWebResponse(await app.handle(request), target);
      } catch (error) {
        // A refusal the handlers understood is already a Response. Reaching
        // here means something genuinely unexpected, and saying so beats a
        // hung request.
        console.error("[roast-log] unhandled request failure", error);
        target.statusCode = 500;
        target.setHeader("content-type", "application/json");
        target.end(
          JSON.stringify({
            error: { code: "INVALID_ACTION", message: "The API failed to handle that request." },
          }),
        );
      }
    })();
  });

  const result: RoastLogServer = {
    server,
    app,
    port: 0,
    listen: (port) =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
          const address = server.address();
          result.port = typeof address === "object" && address !== null ? address.port : port;
          resolve(result.port);
        });
      }),
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => {
          // The database closes AFTER the last request has been answered.
          app.close();
          if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING")
            reject(error);
          else resolve();
        });
        // Sockets kept alive by a browser would otherwise hold the process open.
        server.closeAllConnections();
      }),
  };
  return result;
};
