import { attachmentView } from "../../src/entities/roast/attachment-view";
import type { AttachmentKind, RoastAttachment } from "../../src/entities/roast/empirical-outcome";
import {
  ApiErrorSchema,
  AttachRequestSchema,
  AttestRoastSourceRequestSchema,
  AttestRoastSourceResponseSchema,
  ConcludeExperimentRequestSchema,
  CreateComparisonRequestSchema,
  CreateExperimentRequestSchema,
  CreateWorkItemRequestSchema,
  DeferredWorkItemSchema,
  RecordColourRequestSchema,
  RoastAttachmentSchema,
  RoastColourMeasurementSchema,
  RoastComparisonSchema,
  RoastEmpiricalOutcomeSchema,
  RoastExperimentSchema,
  RoastReviewSchema,
  SaveTasteRequestSchema,
  SetRoastExecutionRequestSchema,
} from "../../src/shared/api/contracts";
import { readAttachment, storeAttachment } from "./attachment-upload";
import { ArtifactStoreError, type ArtifactStore } from "./artifact-store-boundary";
import {
  EmpiricalRefusal,
  type EmpiricalRepository,
  type createEmpiricalService,
} from "./service";
import { ConcurrentWriteConflict, type AwaitableMethods } from "../awaitable";

type EmpiricalService = ReturnType<typeof createEmpiricalService>;

/**
 * The empirical REST boundary: review, deferred work, experiments, source
 * attestation, controlled comparisons and artifacts.
 *
 * Deliberately boring, exactly like the core-roast boundary beside it:
 *
 *   validate request → call the service → project → respond
 *
 * NO EMPIRICAL RULE LIVES HERE. Which task a save completes, whether an
 * experiment may be concluded twice, what a reclassification is allowed to
 * touch and what an attachment is permitted to mean all belong to the service
 * and the entities beneath it.
 */

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "content-type": "application/json" } });

type Code = "NOT_FOUND" | "INVALID_ACTION" | "INVALID_REQUEST" | "STALE_REVISION";

const refuse = (status: number, code: Code, message: string) =>
  json(ApiErrorSchema.parse({ error: { code, message } }), status);

const parseBody = async (request: Request): Promise<unknown> => {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
};

const malformed = (issue: string | undefined) =>
  refuse(400, "INVALID_REQUEST", issue ?? "Malformed request.");

/**
 * A domain refusal, mapped to a code rather than surfacing as a 500.
 *
 * "No such roast" and "that task is already done" need different responses
 * from the caller, so the transport keeps them apart.
 */
const run = async (action: () => unknown | Promise<unknown>): Promise<Response> => {
  try {
    return json(await action());
  } catch (error) {
    if (error instanceof ConcurrentWriteConflict)
      return refuse(409, "STALE_REVISION", error.message);
    if (error instanceof ArtifactStoreError)
      return refuse(422, "INVALID_ACTION", error.message);
    if (!(error instanceof EmpiricalRefusal)) throw error;
    return /^No /.test(error.message)
      ? refuse(404, "NOT_FOUND", error.message)
      : refuse(422, "INVALID_ACTION", error.message);
  }
};

/**
 * The uploaded artifact, read off the request itself.
 *
 * The bytes ARE the body: a browser multipart envelope buys nothing here and
 * costs a parser. What travels beside them is small and typed — the kind and
 * an optional task in the query string, the media type in `content-type`, and
 * the original name in a header, percent-encoded so it can never split a
 * header or arrive in an ambiguous encoding.
 *
 * The name is a LABEL. It is stored as metadata and never used to build a path.
 */
const readUpload = async (
  request: Request,
): Promise<{ bytes: Uint8Array; fileName: string; mediaType: string }> => {
  const raw = request.headers.get("x-artifact-filename") ?? "";
  let fileName = raw;
  try {
    fileName = decodeURIComponent(raw);
  } catch {
    // A malformed encoding is a bad label, not a reason to lose the artifact.
  }
  return {
    bytes: new Uint8Array(await request.arrayBuffer()),
    fileName,
    mediaType: request.headers.get("content-type") ?? "",
  };
};

const wire = (attachment: RoastAttachment) =>
  RoastAttachmentSchema.parse(attachmentView(attachment));

export const createEmpiricalRestHandler = (
  service: AwaitableMethods<EmpiricalService>,
  repository: AwaitableMethods<EmpiricalRepository>,
  store: ArtifactStore,
) =>
  async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    if (path === "/api/work-items" && method === "GET")
      return json(DeferredWorkItemSchema.array().parse(await repository.workItems()));

    if (path === "/api/work-items" && method === "POST") {
      const parsed = CreateWorkItemRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      return run(async () =>
        DeferredWorkItemSchema.parse(await service.createWorkItem(parsed.data)),
      );
    }

    if (path === "/api/experiments" && method === "POST") {
      const parsed = CreateExperimentRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      return run(async () =>
        RoastExperimentSchema.parse(
          await service.createExperiment(
            {
              hypothesis: parsed.data.hypothesis,
              baselineRoastId: parsed.data.baselineRoastId,
              intendedChange: parsed.data.intendedChange,
              roastId: parsed.data.roastId ?? null,
              // The roaster wrote this down themselves. It is a real record of
              // a real intention, whatever the roasts around it are.
              sourceClassification: "REAL_ARTIFACT",
            },
            parsed.data.conclusionTask ?? null,
          ),
        ),
      );
    }

    const conclusion = path.match(/^\/api\/experiments\/([^/]+)\/conclusion$/);
    if (conclusion && method === "POST") {
      const parsed = ConcludeExperimentRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      return run(async () =>
        RoastExperimentSchema.parse(
          await service.concludeExperiment(
            decodeURIComponent(conclusion[1]!),
            parsed.data.conclusion,
            parsed.data.conclusionNote ?? null,
            parsed.data.taskId,
          ),
        ),
      );
    }

    if (path === "/api/comparisons" && method === "POST") {
      const parsed = CreateComparisonRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      return run(async () =>
        RoastComparisonSchema.parse(
          await service.createComparison(
            {
              roastAId: parsed.data.roastAId,
              roastBId: parsed.data.roastBId,
              evaluationMethod: parsed.data.evaluationMethod,
              blindVsKnown: parsed.data.blindVsKnown,
              evaluatedAt: parsed.data.evaluatedAt,
              result: parsed.data.result,
              note: parsed.data.note ?? null,
            },
            parsed.data.taskId,
          ),
        ),
      );
    }

    const content = path.match(/^\/api\/attachments\/([^/]+)\/content$/);
    if (content && method === "GET") {
      const attachmentId = decodeURIComponent(content[1]!);
      try {
        const { attachment, bytes } = await readAttachment(
          { service: { attachment: (id) => repository.attachment(id) }, store },
          attachmentId,
        );
        // The exact bytes that were stored. Copied into a fresh buffer only
        // because a Response body wants one, never transformed.
        const body = bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;
        return new Response(body, {
          status: 200,
          headers: {
            "content-type": attachment.mediaType,
            "content-length": String(attachment.byteSize),
            // A reference artifact, handed back exactly as it arrived. The
            // filename is a LABEL here too — quoted, and never a path.
            "content-disposition": `inline; filename="${attachment.fileName.replaceAll('"', "")}"`,
          },
        });
      } catch (error) {
        if (error instanceof EmpiricalRefusal || error instanceof ArtifactStoreError)
          return refuse(404, "NOT_FOUND", error.message);
        throw error;
      }
    }

    const roast = path.match(/^\/api\/roasts\/([^/]+)\/(review|review\/execution|colour|taste|source|attachments)$/);
    if (!roast) return refuse(404, "NOT_FOUND", "No such REST route.");
    const roastId = decodeURIComponent(roast[1]!);
    const resource = roast[2]!;

    if (resource === "review" && method === "GET") {
      const outcome = await repository.roast(roastId);
      if (!outcome) return refuse(404, "NOT_FOUND", `No roast ${roastId}.`);
      return json(
        RoastReviewSchema.parse({
          outcome,
          colours: await repository.coloursForRoast(roastId),
          attachments: (await repository.attachmentsForRoast(roastId)).map(attachmentView),
          experiment: await repository.experimentForRoast(roastId),
          workItems: await repository.workItemsForRoast(roastId),
          comparisons: await repository.comparisonsForRoast(roastId),
        }),
      );
    }

    if (resource === "review/execution" && method === "PATCH") {
      const parsed = SetRoastExecutionRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      return run(async () =>
        RoastEmpiricalOutcomeSchema.parse(
          await service.setExecution(roastId, parsed.data.execution),
        ),
      );
    }

    if (resource === "colour" && method === "POST") {
      const parsed = RecordColourRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      return run(async () =>
        RoastColourMeasurementSchema.parse(
          await service.recordColour(parsed.data.taskId, {
            roastId,
            value: parsed.data.value,
            scale: parsed.data.scale,
            device: parsed.data.device ?? null,
            sampleForm: parsed.data.sampleForm,
            measuredAt: parsed.data.measuredAt,
            // Measured by hand on a real roast. Never inherited from whatever
            // the roast record happens to be classified as.
            sourceClassification: "REAL_ARTIFACT",
          }),
        ),
      );
    }

    if (resource === "taste" && method === "POST") {
      const parsed = SaveTasteRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      return run(async () =>
        RoastEmpiricalOutcomeSchema.parse(
          await service.saveTaste(
            roastId,
            {
              // The contract validates the shape; the domain owns the closed
              // vocabulary inside it, which Zod has already checked.
              descriptive: parsed.data.descriptive as never,
              preference: parsed.data.preference,
            },
            parsed.data.taskId,
          ),
        ),
      );
    }

    /**
     * Reclassification, and ONLY reclassification.
     *
     * It has its own route because it is its own act. No roast edit, artifact
     * upload, tasting or note reaches it, and it touches no event: confirming
     * that a roast really happened says nothing about how its timings were
     * captured.
     */
    if (resource === "source" && method === "POST") {
      const parsed = AttestRoastSourceRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      return run(async () =>
        AttestRoastSourceResponseSchema.parse(
          await service.attestSource(
            roastId,
            parsed.data.classification,
            parsed.data.note ?? null,
            parsed.data.taskId,
          ),
        ),
      );
    }

    if (resource === "attachments" && method === "POST") {
      const taskId = url.searchParams.get("taskId");
      const parsed = AttachRequestSchema.safeParse({
        kind: url.searchParams.get("kind"),
        ...(taskId ? { taskId } : {}),
      });
      if (!parsed.success) return malformed(parsed.error.issues[0]?.message);
      const upload = await readUpload(request);
      return run(async () =>
        wire(
          await storeAttachment(
            { service, store },
            {
              roastId,
              kind: parsed.data.kind as AttachmentKind,
              fileName: upload.fileName,
              mediaType: upload.mediaType,
              bytes: upload.bytes,
              ...(parsed.data.taskId ? { taskId: parsed.data.taskId } : {}),
            },
          ),
        ),
      );
    }

    return refuse(404, "NOT_FOUND", "No such REST route.");
  };
