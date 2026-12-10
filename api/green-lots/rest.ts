import {
  ApiErrorSchema,
  LotListSchema,
  LotSchema,
  SaveLotRequestSchema,
} from "../../src/shared/api/contracts";
import { LotError, type LotRepository } from "./repository";

const json = (body: unknown, status = 200): Response => Response.json(body, { status });

const refuse = (status: number, code: "NOT_FOUND" | "INVALID_REQUEST" | "INVALID_ACTION", message: string) =>
  json(ApiErrorSchema.parse({ error: { code, message } }), status);

const PATH = /^\/api\/green-lots(?:\/([^/]+))?$/;

export const createLotRestHandler = (lots: LotRepository) =>
  async (request: Request): Promise<Response> => {
    const match = PATH.exec(new URL(request.url).pathname);
    if (!match) return refuse(404, "NOT_FOUND", "No such lot route.");
    const id = match[1] === undefined ? undefined : decodeURIComponent(match[1]);

    const body = async () => SaveLotRequestSchema.safeParse(await request.json().catch(() => undefined));

    try {
      if (id === undefined && request.method === "GET") return json(LotListSchema.parse(await lots.list()));
      if (id === undefined && request.method === "POST") {
        const parsed = await body();
        if (!parsed.success) return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed lot.");
        return json(LotSchema.parse(await lots.create(parsed.data)), 201);
      }
      if (id !== undefined && request.method === "GET") return json(LotSchema.parse(await lots.get(id)));
      if (id !== undefined && request.method === "PUT") {
        const parsed = await body();
        if (!parsed.success) return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed lot.");
        return json(LotSchema.parse(await lots.save(id, parsed.data)));
      }
      return refuse(405, "INVALID_REQUEST", `${request.method} is not allowed here.`);
    } catch (error) {
      if (error instanceof LotError) return refuse(error.code === "NOT_FOUND" ? 404 : 409, error.code, error.message);
      throw error;
    }
  };
