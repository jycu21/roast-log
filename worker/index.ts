import { createWorkerRoastLogApp } from "./app";
import type { Env } from "./env";

const apps = new WeakMap<D1Database, Promise<Awaited<ReturnType<typeof createWorkerRoastLogApp>>>>();

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let app = apps.get(env.DB);
    if (!app) {
      app = createWorkerRoastLogApp(env);
      apps.set(env.DB, app);
    }
    try {
      return await (await app).handle(request);
    } catch (error) {
      console.error("[roast-log-worker] unhandled request failure", error);
      return Response.json(
        { error: { code: "INVALID_ACTION", message: "The API failed to handle that request." } },
        { status: 500 },
      );
    }
  },
} satisfies ExportedHandler<Env>;
