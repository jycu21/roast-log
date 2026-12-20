import { z } from "zod";
import {
  ApiErrorSchema,
  CreateRoasterRequestSchema,
  RemoveRoasterResponseSchema,
  RoasterSchema,
  SaveControlsRequestSchema,
  SaveSizeRequestSchema,
  SetDefaultSizeRequestSchema,
} from "../../src/shared/api/contracts";
import { RoasterError, type RoasterRepository } from "./repository";

const json = (body: unknown, status = 200): Response => Response.json(body, { status });

const refuse = (status: number, code: "NOT_FOUND" | "INVALID_REQUEST" | "INVALID_ACTION", message: string) =>
  json(ApiErrorSchema.parse({ error: { code, message } }), status);

const parse = async <T>(schema: z.ZodType<T>, request: Request) => {
  const body: unknown = await request.json().catch(() => undefined);
  return schema.safeParse(body);
};

const PATH = /^\/api\/roasters(?:\/([^/]+)(?:\/(controls|sizes|default-size)(?:\/(\d+))?)?)?$/;

export const createRoasterRestHandler = (roasters: RoasterRepository) =>
  async (request: Request): Promise<Response> => {
    const match = PATH.exec(new URL(request.url).pathname);
    if (!match) return refuse(404, "NOT_FOUND", "No such roaster route.");
    const [, rawId, part, rawGrams] = match;
    const id = rawId === undefined ? undefined : decodeURIComponent(rawId);
    const grams = rawGrams === undefined ? undefined : Number(rawGrams);
    const roaster = (value: unknown, status = 200) => json(RoasterSchema.parse(value), status);

    try {
      if (id === undefined && request.method === "GET")
        return json(RoasterSchema.array().parse(await roasters.list()));

      if (id === undefined && request.method === "POST") {
        const body = await parse(CreateRoasterRequestSchema, request);
        if (!body.success) return refuse(400, "INVALID_REQUEST", "A roaster needs a name.");
        return roaster(await roasters.create(body.data.name), 201);
      }

      if (id !== undefined && part === undefined && request.method === "GET")
        return roaster(await roasters.get(id));

      if (id !== undefined && part === undefined && request.method === "DELETE")
        return json(RemoveRoasterResponseSchema.parse({ roasterId: id, ...(await roasters.remove(id)) }));

      if (id !== undefined && part === "controls" && request.method === "PUT") {
        const body = await parse(SaveControlsRequestSchema, request);
        if (!body.success) return refuse(400, "INVALID_REQUEST", body.error.issues[0]?.message ?? "Malformed controls.");
        return roaster(await roasters.saveControls(id, body.data));
      }

      if (id !== undefined && part === "default-size" && grams === undefined && request.method === "PUT") {
        const body = await parse(SetDefaultSizeRequestSchema, request);
        if (!body.success) return refuse(400, "INVALID_REQUEST", "Name the batch size.");
        return roaster(await roasters.setDefault(id, body.data.slotId));
      }

      if (id !== undefined && part === "sizes" && grams !== undefined && grams > 0) {
        if (request.method === "PUT") {
          const body = await parse(SaveSizeRequestSchema, request);
          if (!body.success) return refuse(400, "INVALID_REQUEST", body.error.issues[0]?.message ?? "Malformed sheet.");
          return roaster(await roasters.saveSize(id, grams, body.data));
        }
        if (request.method === "DELETE") return roaster(await roasters.removeSize(id, grams));
      }

      return refuse(405, "INVALID_REQUEST", `${request.method} is not allowed here.`);
    } catch (error) {
      if (error instanceof RoasterError)
        return refuse(error.code === "NOT_FOUND" ? 404 : 409, error.code, error.message);
      throw error;
    }
  };
