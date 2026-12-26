import { sql, type Store } from "../store";
import type { z } from "zod";
import {
  ApiErrorSchema,
  CreateRoastRecordRequestSchema,
  LotProfileListSchema,
  SaveProfileRequestSchema,
  SaveProfileNameRequestSchema,
  PlanFieldsSchema,
  PlanListSchema,
  PlanSchema,
  RoastRecordSchema,
  RoastSummaryListSchema,
  SaveCuppingRequestSchema,
  CuppingDraftSchema,
  SaveCuppingQueueRequestSchema,
  SaveNextRoastRequestSchema,
  SaveRoastRecordRequestSchema,
  SaveRoastedWeightRequestSchema,
  LinkStepsRequestSchema,
} from "../../src/shared/api/contracts";
import { RoastBookError, type RoastBookRepository } from "./repository";

const json = (body: unknown, status = 200): Response => Response.json(body, { status });

const refuse = (status: number, code: "NOT_FOUND" | "INVALID_REQUEST" | "INVALID_ACTION", message: string) =>
  json(ApiErrorSchema.parse({ error: { code, message } }), status);

class BadRequest extends Error {}

// The legacy form and event editor cannot carry a Roast Book revision or
// preserve field evidence. Keep their reads and original records available.
export const guardRecordWrites = (store: Store, handler: (request: Request) => Promise<Response>) =>
  async (request: Request): Promise<Response> => {
    if (request.method !== "GET") {
      const match = new URL(request.url).pathname.match(/^\/api\/roasts\/([^/]+)(?:\/events(?:\/[^/]+)?)?$/);
      if (match && await store.first(sql("SELECT 1 FROM roast_core WHERE roast_id = ? AND execution_json IS NOT NULL",
        decodeURIComponent(match[1]!))))
        return refuse(409, "INVALID_ACTION", "Use Finish details to preserve the recorded measurements and their revisions.");
    }
    return handler(request);
  };

const PLANS = /^\/api\/plans(?:\/([^/]+))?$/;
const ROASTS = /^\/api\/roast-records(?:\/([^/]+)(?:\/(cupping|cupping-draft|cupping-queue|next-roast|profile|profile-name|roasted-weight|link-steps))?)?$/;

export const createRoastBookRestHandler = (book: RoastBookRepository) =>
  async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const { method } = request;
    const body = async <T extends z.ZodType>(schema: T): Promise<z.infer<T>> => {
      const parsed = schema.safeParse(await request.json().catch(() => undefined));
      if (!parsed.success) throw new BadRequest(parsed.error.issues[0]?.message ?? "Malformed request.");
      return parsed.data;
    };
    const lotId = () => {
      const value = url.searchParams.get("lotId");
      if (!value) throw new BadRequest("Name the lot with ?lotId=.");
      return value;
    };

    try {
      if (url.pathname === "/api/lot-profiles" && method === "GET")
        return json(LotProfileListSchema.parse({ profiles: await book.profiles(lotId()) }));

      const plan = PLANS.exec(url.pathname);
      if (plan) {
        const id = plan[1] === undefined ? undefined : decodeURIComponent(plan[1]);
        if (id === undefined && method === "GET")
          return json(PlanListSchema.parse({ plans: await book.openPlans(url.searchParams.get("lotId") ?? undefined) }));
        if (id === undefined && method === "POST") return json(PlanSchema.parse(await book.createPlan(await body(PlanFieldsSchema))), 201);
        if (id !== undefined && method === "GET") return json(PlanSchema.parse(await book.plan(id)));
        if (id !== undefined && method === "PUT") return json(PlanSchema.parse(await book.savePlan(id, await body(PlanFieldsSchema))));
      }

      const roast = ROASTS.exec(url.pathname);
      if (roast) {
        const id = roast[1] === undefined ? undefined : decodeURIComponent(roast[1]);
        const part = roast[2];
        if (id === undefined && method === "GET") {
          const lot = url.searchParams.get("lotId");
          const drafts = url.searchParams.get("drafts") === "1";
          return json(RoastSummaryListSchema.parse({ roasts: await book.roasts({ ...(lot ? { lotId: lot } : {}), drafts }) }));
        }
        if (id === undefined && method === "POST")
          return json(RoastRecordSchema.parse(await book.createRoast(await body(CreateRoastRecordRequestSchema))), 201);
        if (id !== undefined && part === undefined && method === "GET") return json(RoastRecordSchema.parse(await book.roast(id)));
        if (id !== undefined && part === undefined && method === "PUT")
          return json(RoastRecordSchema.parse(await book.saveRoast(id, await body(SaveRoastRecordRequestSchema))));
        if (id !== undefined && part === undefined && method === "DELETE") {
          await book.deleteRoast(id);
          return new Response(null, { status: 204 });
        }
        if (id !== undefined && part === "roasted-weight" && method === "PUT") {
          const { roastedGrams, requestId, revision, notTaken } = await body(SaveRoastedWeightRequestSchema);
          return json(RoastRecordSchema.parse(await book.saveRoastedWeight(id, roastedGrams, requestId, revision, notTaken)));
        }
        if (id !== undefined && part === "link-steps" && method === "PUT")
          return json(RoastRecordSchema.parse(await book.linkSteps(id, await body(LinkStepsRequestSchema))));
        if (id !== undefined && part === "cupping-queue" && method === "PUT") {
          const { skipCupping, revision } = await body(SaveCuppingQueueRequestSchema);
          return json(RoastRecordSchema.parse(await book.saveCuppingQueue(id, skipCupping, revision)));
        }
        if (id !== undefined && part === "cupping-draft" && method === "PUT")
          return json(RoastRecordSchema.parse(await book.saveCuppingDraft(id, await body(CuppingDraftSchema))));
        if (id !== undefined && part === "cupping-draft" && method === "DELETE")
          return json(RoastRecordSchema.parse(await book.clearCuppingDraft(id)));
        if (id !== undefined && part === "cupping" && method === "PUT")
          return json(RoastRecordSchema.parse(await book.saveCupping(id, await body(SaveCuppingRequestSchema))));
        if (id !== undefined && part === "next-roast" && method === "PUT")
          return json(RoastRecordSchema.parse(await book.saveNextRoast(id, (await body(SaveNextRoastRequestSchema)).nextRoast)));
        if (id !== undefined && part === "profile-name" && method === "PUT")
          return json(RoastRecordSchema.parse(await book.saveProfileName(id, (await body(SaveProfileNameRequestSchema)).name)));
        if (id !== undefined && part === "profile" && method === "PUT")
          return json(RoastRecordSchema.parse(await book.saveProfile(id, (await body(SaveProfileRequestSchema)).name)));
      }
      return refuse(405, "INVALID_REQUEST", `${method} is not allowed here.`);
    } catch (error) {
      if (error instanceof BadRequest) return refuse(400, "INVALID_REQUEST", error.message);
      if (error instanceof RoastBookError) return refuse(error.code === "NOT_FOUND" ? 404 : 409, error.code, error.message);
      throw error;
    }
  };
