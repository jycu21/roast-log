import { canEdit, fromOwnSite, isWrite, type AccessConfig } from "./access";
import { createWorkerRoastLogApp } from "./app";
import type { Env } from "./env";

const apps = new WeakMap<D1Database, Promise<Awaited<ReturnType<typeof createWorkerRoastLogApp>>>>();

const accessConfig = (env: Env): AccessConfig => ({
  guard: env.ACCESS_GUARD,
  teamDomain: env.ACCESS_TEAM_DOMAIN,
  audience: env.ACCESS_AUD,
  ownerEmail: env.OWNER_EMAIL,
});

const PRIVATE = { "cache-control": "private, no-store" };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const access = accessConfig(env);

    // Cloudflare Access sits in front of this path: reaching it means signed in.
    if (url.pathname === "/api/login") return Response.redirect(new URL("/", url).toString(), 302);
    if (url.pathname === "/api/session")
      return Response.json({ canEdit: await canEdit(request, access) }, { headers: PRIVATE });
    if (
      isWrite(request.method, url.pathname) &&
      !(access.guard === "off" || (fromOwnSite(request) && (await canEdit(request, access))))
    )
      return Response.json(
        { error: { code: "INVALID_ACTION", message: "This roast log is view only. Sign in to make changes." } },
        { status: 403, headers: PRIVATE },
      );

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
