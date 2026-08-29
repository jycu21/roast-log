import { descriptiveFromCupping } from "../../src/features/cupping/lib/cupping-record";
import { BASE_SCORE, cupTotal, judgedTotal } from "../../src/features/cupping/lib/sca-score";
import {
  ApiErrorSchema,
  RecordCuppingRequestSchema,
  RoastDetailRestSchema,
} from "../../src/shared/api/contracts";
import type { SqliteCoreRoastRepository } from "../core/sqlite-roast-repository";
import { EmpiricalRefusal, type EmpiricalRepository, type createEmpiricalService } from "../empirical/service";
import type { AwaitableMethods } from "../awaitable";

type EmpiricalService = ReturnType<typeof createEmpiricalService>;

/**
 * Recording a tasting, in one place.
 *
 * The SCA sheet is the operator's tasting surface. Everything it produces is
 * written here, in one request:
 *
 *   the score and its outcomes  → the roast record
 *   what the cup tasted of      → the durable descriptive sensory record
 *   worth repeating / reference → the planning state, ONLY when stated
 *
 * That last line is the point of the route. Approval and reference used to be
 * inferred from the primary outcome, in a store the planner never read — so a
 * roaster could approve a coffee and watch the next plan ignore it. Now the
 * operator says so explicitly and `resolvePlan` sees it.
 *
 * NOTHING IS INFERRED. Liking a cup does not approve the roast, approving it
 * does not make it the reference, and a high score does neither.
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

export const createCuppingRestHandler = (
  core: AwaitableMethods<SqliteCoreRoastRepository>,
  service: AwaitableMethods<EmpiricalService>,
  empirical: AwaitableMethods<EmpiricalRepository>,
  now: () => string = () => new Date().toISOString(),
) =>
  async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;

    if (path === "/api/tasting-notes" && request.method === "GET")
      return json(await core.tastingNoteVocabulary());

    const match = path.match(/^\/api\/roasts\/([^/]+)\/cupping$/);
    if (!match || request.method !== "POST")
      return refuse(404, "NOT_FOUND", "No such REST route.");
    const roastId = decodeURIComponent(match[1]!);

    const parsed = RecordCuppingRequestSchema.safeParse(await parseBody(request));
    if (!parsed.success)
      return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    const input = parsed.data;

    const existing = await core.detail(roastId);
    if (!existing) return refuse(404, "NOT_FOUND", `No roast ${roastId}.`);

    try {
      /**
       * The roast record first, then the sensory record, then the approval.
       *
       * Each step is durable on its own, and the order is the one that fails
       * safely: a tasting saved without its approval is a tasting the operator
       * can approve by reopening the sheet, whereas an approval with no tasting
       * behind it would be a planning decision resting on nothing.
       */
      const detail = await core.recordCupping(roastId, {
        cupping: {
          ...input.score,
          judgedTotal: judgedTotal(input.score),
          baseScore: BASE_SCORE,
          total: cupTotal(input.score),
          cuppedAt: now(),
          primaryOutcome: input.primaryOutcome,
          secondaryOutcome: input.secondaryOutcome ?? null,
          versusPrevious: input.versusPrevious ?? null,
        },
        notes: input.notes ?? existing.notes,
        tastingNotes: input.tastingNotes ?? existing.tastingNotes,
      });

      const outcome = await empirical.roast(roastId);
      if (outcome) {
        // Through the same service action the deferred tasting task uses, so
        // there is one writer of the descriptive record and not two.
        const pending = (await empirical.workItemsForRoast(roastId))
          .find((item) => item.kind === "TASTE_ROAST" && item.status === "PENDING");
        await service.saveOutcome(
          roastId,
          {
            axis: "DESCRIPTIVE",
            value: descriptiveFromCupping(input, {
              flavourDescriptors: outcome.descriptive?.flavourDescriptors ?? [],
              notes: outcome.descriptive?.notes ?? existing.notes,
            }),
          },
          pending?.id,
        );

        /**
         * The operator's own words about the roast, kept beside the cup's.
         *
         * `approvedForRepeat` and `preferredReference` are what they ticked —
         * not a reading of the score. Preference and goal fit stay untouched:
         * the sheet never asked, and an unasked question has no answer.
         */
        if (input.approval) {
          const current = (await empirical.roast(roastId))!;
          await service.saveOutcome(roastId, {
            axis: "PREFERENCE",
            value: {
              preference: current.preference?.preference ?? null,
              targetFit: current.preference?.targetFit ?? null,
              worksForBlack: current.preference?.worksForBlack ?? null,
              worksForMilk: current.preference?.worksForMilk ?? null,
              approvedForRepeat: input.approval.cuppingVerdict === "APPROVED",
              preferredReference: input.approval.isReference,
              notes: current.preference?.notes ?? null,
            },
          });
        }
      }

      let approvalWrite: void | Promise<void>;
      /* The invariant remains the same as the synchronous local form:
      if (input.approval)
        core.setApprovalReference(...)
      D1 adds only the awaited completion below. */
      if (input.approval)
        approvalWrite = core.setApprovalReference(
          roastId,
          input.approval.cuppingVerdict,
          input.approval.isReference,
        );
      await approvalWrite!;

      return json(
        RoastDetailRestSchema.parse(input.approval ? (await core.detail(roastId))! : detail),
      );
    } catch (error) {
      if (error instanceof EmpiricalRefusal)
        return refuse(422, "INVALID_ACTION", error.message);
      const message = error instanceof Error ? error.message : "The cupping could not be saved.";
      return message.startsWith("No roast")
        ? refuse(404, "NOT_FOUND", message)
        : refuse(422, "INVALID_ACTION", message);
    }
  };
