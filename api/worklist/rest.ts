import { ApiErrorSchema, WorklistProjectionSchema } from "../../src/shared/api/contracts";
import type { SqliteCoreRoastRepository } from "../core/sqlite-roast-repository";
import type { AwaitableMethods } from "../awaitable";

const json = (body: unknown, status = 200): Response =>
  Response.json(body, {
    status,
    headers: { "content-type": "application/json" },
  });

/**
 * Current work and attention are read models over the durable core database.
 * The repository performs the bounded SQL/event reads; this layer only routes
 * and validates the response contract.
 */
export const createWorklistRestHandler = (core: AwaitableMethods<SqliteCoreRoastRepository>) =>
  async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === "/api/worklist" && request.method === "GET")
      return json(WorklistProjectionSchema.parse(await core.worklistProjection()));

    return json(
      ApiErrorSchema.parse({
        error: { code: "NOT_FOUND", message: "No such REST route." },
      }),
      404,
    );
  };
