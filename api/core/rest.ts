import {
  ApiErrorSchema,
  CreateRoastRequestSchema,
  PatchRoastRequestSchema,
  RoastContextSchema,
  RoastDetailRestSchema,
  RoastListRequestSchema,
  RoastListResponseSchema,
} from "../../src/shared/api/contracts";
import type { SqliteCoreRoastRepository } from "./sqlite-roast-repository";
import type { AwaitableMethods } from "../awaitable";

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "content-type": "application/json" } });

const refuse = (status: number, code: "NOT_FOUND" | "INVALID_REQUEST", message: string) =>
  json(ApiErrorSchema.parse({ error: { code, message } }), status);

const body = async (request: Request): Promise<unknown> => {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
};

/** Framework-neutral core-roast REST boundary. Event and review routes stay separate. */
export const createCoreRoastRestHandler = (repository: AwaitableMethods<SqliteCoreRoastRepository>) =>
  async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/api/roasts/context" && request.method === "GET")
      return json(RoastContextSchema.parse(await repository.context()));

    if (url.pathname === "/api/roasts" && request.method === "GET") {
      let filter: unknown;
      let sort: unknown;
      try {
        filter = url.searchParams.has("filter")
          ? JSON.parse(url.searchParams.get("filter")!) : undefined;
        sort = url.searchParams.has("sort")
          ? JSON.parse(url.searchParams.get("sort")!) : undefined;
      } catch {
        return refuse(400, "INVALID_REQUEST", "Malformed list filter or sort.");
      }
      const parsed = RoastListRequestSchema.safeParse({
        filter,
        sort,
        first: url.searchParams.has("first")
          ? Number(url.searchParams.get("first")) : undefined,
        after: url.searchParams.get("after") ?? undefined,
      });
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      return json(RoastListResponseSchema.parse(await repository.list(parsed.data)));
    }

    if (url.pathname === "/api/roasts" && request.method === "POST") {
      const parsed = CreateRoastRequestSchema.safeParse(await body(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      const basis = parsed.data.plan?.resolution.basis.kind;
      if (basis === "GREEN_RULE_ONLY" || basis === "GREEN_RULE_WITH_HISTORY")
        return refuse(422, "INVALID_REQUEST", "Unsupported policy. Use Plan to choose a reference or write a manual sheet.");
      try {
        return json(await repository.create(parsed.data), 201);
      } catch (error) {
        return refuse(422, "INVALID_REQUEST", error instanceof Error ? error.message : "Roast creation failed.");
      }
    }

    const match = url.pathname.match(/^\/api\/roasts\/([^/]+)$/);
    if (!match) return refuse(404, "NOT_FOUND", "No such REST route.");
    const roastId = decodeURIComponent(match[1]!);
    if (request.method === "GET") {
      const detail = await repository.detail(roastId);
      return detail
        ? json(RoastDetailRestSchema.parse(detail))
        : refuse(404, "NOT_FOUND", `No roast ${roastId}.`);
    }
    if (request.method === "PATCH") {
      const parsed = PatchRoastRequestSchema.safeParse(await body(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      try {
        return json(RoastDetailRestSchema.parse(await repository.patch(roastId, parsed.data)));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Roast update failed.";
        return message.startsWith("No roast")
          ? refuse(404, "NOT_FOUND", message)
          : refuse(422, "INVALID_REQUEST", message);
      }
    }
    return refuse(404, "NOT_FOUND", "No such REST route.");
  };
