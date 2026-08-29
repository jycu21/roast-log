import {
  ApiErrorSchema,
  CreateGreenLotRequestSchema,
  GreenLotDetailResponseSchema,
  GreenLotListResponseSchema,
  GreenLotSortSchema,
  PatchGreenLotRequestSchema,
} from "../../src/shared/api/contracts";
import type { SqliteGreenLotRepository } from "./sqlite-lot-repository";
import type { AwaitableMethods } from "../awaitable";

/**
 * The green lot boundary: read, create, edit.
 *
 * Boring on purpose, like the others — parse, call the repository, respond.
 * There is NO PLANNING LOGIC HERE and there must never be: what a density
 * implies for a roast belongs to generic-v1 and the batch profile, and a route
 * that started interpreting a measurement would become a second opinion about
 * the coffee.
 *
 * The point of this file is narrower and more important than what it does: it
 * is the only way the lots screen reaches lot data, and it reaches the same
 * table the planner reads.
 */

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "content-type": "application/json" } });

type Code = "NOT_FOUND" | "INVALID_REQUEST" | "INVALID_ACTION";

const refuse = (status: number, code: Code, message: string) =>
  json(ApiErrorSchema.parse({ error: { code, message } }), status);

const parseBody = async (request: Request): Promise<unknown> => {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
};

export const createGreenLotRestHandler = (lots: AwaitableMethods<SqliteGreenLotRepository>) =>
  async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/lots" && request.method === "GET") {
      let sort: unknown;
      try {
        sort = url.searchParams.has("sort")
          ? JSON.parse(url.searchParams.get("sort")!)
          : undefined;
      } catch {
        return refuse(400, "INVALID_REQUEST", "Malformed lot sort.");
      }
      const parsed =
        sort === undefined ? { success: true as const, data: undefined } : GreenLotSortSchema.safeParse(sort);
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed lot sort.");
      return json(
        GreenLotListResponseSchema.parse({
          lots: await lots.list(parsed.data ?? null),
          processVocabulary: await lots.processVocabulary(),
        }),
      );
    }

    if (path === "/api/lots" && request.method === "POST") {
      const parsed = CreateGreenLotRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      try {
        return json(
          GreenLotDetailResponseSchema.parse({
            lot: await lots.create(parsed.data),
            processVocabulary: await lots.processVocabulary(),
          }),
          201,
        );
      } catch (error) {
        return refuse(
          422,
          "INVALID_ACTION",
          error instanceof Error ? error.message : "The lot could not be created.",
        );
      }
    }

    const match = path.match(/^\/api\/lots\/([^/]+)$/);
    if (!match) return refuse(404, "NOT_FOUND", "No such REST route.");
    const lotId = decodeURIComponent(match[1]!);

    if (request.method === "GET") {
      const lot = await lots.byId(lotId);
      return lot
        ? json(
            GreenLotDetailResponseSchema.parse({
              lot,
              processVocabulary: await lots.processVocabulary(),
            }),
          )
        : refuse(404, "NOT_FOUND", `No green lot ${lotId}.`);
    }

    if (request.method === "PATCH") {
      const parsed = PatchGreenLotRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      try {
        return json(
          GreenLotDetailResponseSchema.parse({
            lot: await lots.patch(lotId, parsed.data),
            processVocabulary: await lots.processVocabulary(),
          }),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "The lot could not be saved.";
        return message.startsWith("No green lot")
          ? refuse(404, "NOT_FOUND", message)
          : refuse(422, "INVALID_ACTION", message);
      }
    }

    return refuse(404, "NOT_FOUND", "No such REST route.");
  };
