import { RoastEventRefusal } from "../../src/entities/roast/roast-event";
import {
  ApiErrorSchema,
  CorrectRoastEventRequestSchema,
  RecordRoastEventRequestSchema,
  RoastEventSchema,
} from "../../src/shared/api/contracts";
import type { createRoastEventService } from "../../src/entities/roast/roast-event";
import { ConcurrentWriteConflict, type AwaitableMethods } from "../awaitable";

type RoastEventService = ReturnType<typeof createRoastEventService>;

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "content-type": "application/json" } });

const refuse = (
  status: number,
  code: "NOT_FOUND" | "INVALID_ACTION" | "INVALID_REQUEST" | "STALE_REVISION",
  message: string,
) =>
  json(ApiErrorSchema.parse({ error: { code, message } }), status);

const parseBody = async (request: Request): Promise<unknown> => {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
};

/** Framework-neutral handlers for the three authoritative REST routes. */
export const createRoastEventRestHandler = (service: AwaitableMethods<RoastEventService>) =>
  async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const match = url.pathname.match(
      /^\/api\/roasts\/([^/]+)\/events(?:\/([^/]+))?$/,
    );
    if (!match) return refuse(404, "NOT_FOUND", "No such REST route.");
    const roastId = decodeURIComponent(match[1]!);
    const eventId = match[2] ? decodeURIComponent(match[2]) : null;

    try {
      if (request.method === "GET" && eventId === null)
        return json(RoastEventSchema.array().parse(await service.list(roastId)));

      if (request.method === "POST" && eventId === null) {
        const parsed = RecordRoastEventRequestSchema.safeParse(
          await parseBody(request),
        );
        if (!parsed.success)
          return refuse(
            400,
            "INVALID_REQUEST",
            parsed.error.issues[0]?.message ?? "Malformed request.",
          );
        return json(RoastEventSchema.parse(await service.record(roastId, parsed.data)));
      }

      if (request.method === "PATCH" && eventId !== null) {
        const parsed = CorrectRoastEventRequestSchema.safeParse(
          await parseBody(request),
        );
        if (!parsed.success)
          return refuse(
            400,
            "INVALID_REQUEST",
            parsed.error.issues[0]?.message ?? "Malformed request.",
          );
        return json(
          RoastEventSchema.parse(await service.correct(roastId, eventId, parsed.data)),
        );
      }

      if (request.method === "DELETE" && eventId !== null) {
        await service.retract(roastId, eventId);
        return json(null);
      }

      return refuse(404, "NOT_FOUND", "No such REST route.");
    } catch (error) {
      if (error instanceof ConcurrentWriteConflict)
        return refuse(409, "STALE_REVISION", error.message);
      if (error instanceof RoastEventRefusal)
        return refuse(
          error.code === "NOT_FOUND" ? 404 : 422,
          error.code,
          error.message,
        );
      throw error;
    }
  };
