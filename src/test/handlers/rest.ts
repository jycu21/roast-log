import { http, HttpResponse } from "msw";

import {
  approveCalibration,
  type EvidenceReview,
} from "../../entities/roast/batch-profile-store";
import type {
  CalibrationTarget,
  MachineBatchProfile,
} from "../../entities/roast/batch-profile";
import {
  M10_CONFIG,
  M2_CONFIG,
  PROBAT_P12_CONFIG,
  type Machine,
} from "../../entities/roast/machine";
import {
  InvalidPlanningActionError,
  PlanningNotFoundError,
  resolvePlanOperation,
  startingPointsOperation,
  type PlanningRepository,
} from "../../features/roasts/lib/resolve-plan-operation";
import { EmpiricalRefusal } from "../../../api/empirical/service";
import {
  readAttachment,
  storeAttachment,
} from "../../../api/empirical/attachment-upload";
import { attachmentView } from "../../entities/roast/attachment-view";
import {
  ApproveCalibrationRequestSchema,
  AttachRequestSchema,
  AttestRoastSourceRequestSchema,
  AttestRoastSourceResponseSchema,
  ConcludeExperimentRequestSchema,
  CreateComparisonRequestSchema,
  CreateExperimentRequestSchema,
  CreateGreenLotRequestSchema,
  CreateMachineRequestSchema,
  CreateWorkItemRequestSchema,
  DeferredWorkItemSchema,
  GreenLotDetailResponseSchema,
  GreenLotListResponseSchema,
  GreenLotSortSchema,
  PatchGreenLotRequestSchema,
  PatchMachineRequestSchema,
  RecordCuppingRequestSchema,
  RoastComparisonSchema,
  RecordColourRequestSchema,
  RoastAttachmentSchema,
  RoastColourMeasurementSchema,
  RoastEmpiricalOutcomeSchema,
  RoastExperimentSchema,
  RoastReviewSchema,
  SetRoastExecutionRequestSchema,
  SaveTasteRequestSchema,
  CorrectRoastEventRequestSchema,
  RecordRoastEventRequestSchema,
  ResolvePlanRequestSchema,
  StartingPointsRequestSchema,
  StartingPointsResponseSchema,
  ResolvePlanResponseSchema,
  RoastEventSchema,
  RoastContextSchema,
  WorklistProjectionSchema,
  RoastDetailRestSchema,
  RoastListRequestSchema,
  RoastListResponseSchema,
  CreateRoastRequestSchema,
  CreateRoastResponseSchema,
  PatchRoastRequestSchema,
  type ApiError,
} from "../../shared/api/contracts";
import {
  createRoaster,
  db,
  deleteRoaster,
  empiricalStore,
  mockArtifactStore,
  legacyTimingFor,
  planningHistoryStore,
  profileStore,
  roastEventStore,
  restCreateLot,
  restCreateRoast,
  restLot,
  restLots,
  restRecordCupping,
  restTastingNotes,
  restPatchLot,
  restPatchRoast,
  restRoastContext,
  restRoastDetail,
  restRoastList,
  updateRoaster,
  queryAttention,
  queryWorkItems,
  restSourceFor,
} from "../db";
import { RoastEventRefusal } from "../../entities/roast/roast-event";

/**
 * REST handlers. Deliberately boring.
 *
 *   validate request → load → call a domain module → persist → respond
 *
 * NO ROASTING LOGIC LIVES HERE. Every rule — what may become a machine
 * default, which revision wins, what a target addresses — belongs to the
 * mutation-tested modules, and a route that restated any of it would become a
 * second place for the rules to drift.
 */

const CONFIGS: Record<string, Machine | undefined> = {
  [M10_CONFIG.name]: M10_CONFIG,
  [M2_CONFIG.name]: M2_CONFIG,
  [PROBAT_P12_CONFIG.name]: PROBAT_P12_CONFIG,
};

const fail = (
  status: number,
  code: ApiError["error"]["code"],
  message: string,
) => HttpResponse.json({ error: { code, message } } satisfies ApiError, { status });

const shapeMachine = (record: {
  id: string;
  name: string;
  active: boolean;
  type: string;
  configKey: string | null;
}) => {
  // Keyed by the AUTHORED key, never the display name — see the REST handler.
  const config = record.configKey ? CONFIGS[record.configKey] : undefined;
  const lastUsedAt = db.roasts
    .filter((roast) => roast.roasterId === record.id)
    .map((roast) => roast.roastDate)
    .sort()
    .at(-1);
  return {
    id: record.id,
    name: record.name,
    manufacturer: config?.manufacturer ?? "",
    model: config?.model ?? "",
    nominalCapacityMinG: config?.nominalCapacityMinG ?? 0,
    nominalCapacityMaxG: config?.nominalCapacityMaxG ?? 0,
    heatingTraits: config?.heatingTraits ?? [],
    // Null for a machine nobody has configured a rule for. It still logs roasts.
    firstRoastHeuristicId: config?.firstRoastHeuristicId ?? null,
    legacyTypeText: record.type || config?.legacyTypeText || null,
    active: record.active,
    controlChannels: config?.controlChannels ?? [],
    sensors: config?.sensors ?? [],
    lastUsedAt: lastUsedAt ? `${lastUsedAt}T09:00:00.000Z` : null,
    roastCount: db.roasts.filter((roast) => roast.roasterId === record.id).length,
  };
};

const shapeProfileSummary = (p: {
  id: string;
  nominalBatchSizeG: number;
  revision: number;
  firstRoastHeuristicId: string | null;
}, machineId: string) => ({
  id: p.id,
  // Domain fixtures currently key authored configuration by machine name.
  // The wire contract uses the real Machine id, explicitly mapped here.
  machineId,
  nominalBatchSizeG: p.nominalBatchSizeG,
  revision: p.revision,
  firstRoastHeuristicId: p.firstRoastHeuristicId,
});

const machineIdForProfile = (profileMachineId: string): string | null =>
  db.roasters.find((machine) => machine.configKey === profileMachineId)?.id ?? null;

const shapeProfile = (profile: MachineBatchProfile, machineId: string) => ({
  ...profile,
  // See shapeProfileSummary: the transport exposes identity, not a display
  // name embedded in authored configuration.
  machineId,
});

/**
 * The empirical service refuses with one error type. The transport maps it to
 * a code rather than letting a domain refusal surface as a 500.
 */
const runEmpirical = async (run: () => object | Promise<object>) => {
  try {
    return HttpResponse.json(await run());
  } catch (error) {
    if (error instanceof EmpiricalRefusal)
      return fail(422, "INVALID_ACTION", error.message);
    const message = error instanceof Error ? error.message : "Refused.";
    return /^No /.test(message)
      ? fail(404, "NOT_FOUND", message)
      : fail(422, "INVALID_ACTION", message);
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

const planningRepository: PlanningRepository = {
  profileById: profileStore.byId,
  machineForProfile: (profile) => {
    const record = db.roasters.find((machine) => machine.configKey === profile.machineId);
    const config = CONFIGS[profile.machineId];
    return record && config
      ? { ...config, id: record.id, active: record.active }
      : null;
  },
  lotById: (id) => {
    const lot = db.greenLots.find((candidate) => candidate.id === id);
    return lot
      ? {
          id: lot.id,
          name: lot.name,
          process: lot.process,
          densityGramsPerLitre: lot.densityGramsPerLitre,
          moisturePct: lot.moisturePct,
        }
      : null;
  },
  lots: () => db.greenLots.map((lot) => ({
    id: lot.id,
    name: lot.name,
    process: lot.process,
    densityGramsPerLitre: lot.densityGramsPerLitre,
    moisturePct: lot.moisturePct,
  })),
  roasts: () => db.roasts.map((roast) => {
    const history = planningHistoryStore.byRoastId(roast.id);
    return {
      id: roast.id,
      batch: roast.batch,
      roastDate: roast.roastDate,
      greenLotId: roast.greenLotId,
      machineBatchProfileId: roast.machineBatchProfileId,
      cuppingVerdict: roast.cuppingVerdict,
      isReference: roast.isReference,
      reachedDrop: legacyTimingFor(roast).dropSeconds != null,
      corrections: history?.corrections ?? null,
      advisorState: roast.advisorState,
      acceptedChange: history?.acceptedChange ?? null,
      planSnapshot: history?.planSnapshot ?? null,
      technicalAssessment: roast.outcomeLearning
        ? roast.outcomeLearning.technical
        : undefined,
      // The same authority the durable path reads: the empirical record, which
      // an attestation updates, not the copy taken at creation.
      sourceClassification: restSourceFor(roast.id),
    };
  }),
};

export const restHandlers = [
  http.get("/api/session", () => HttpResponse.json({ canEdit: true })),
  http.get("/api/worklist", () =>
    HttpResponse.json(
      WorklistProjectionSchema.parse({
        workItems: queryWorkItems(),
        attention: queryAttention(),
      }),
    ),
  ),

  http.get("/api/roasts/context", () =>
    HttpResponse.json(RoastContextSchema.parse(restRoastContext())),
  ),

  http.get("/api/roasts", ({ request }) => {
    const url = new URL(request.url);
    try {
      const parsed = RoastListRequestSchema.parse({
        ...(url.searchParams.has("filter")
          ? { filter: JSON.parse(url.searchParams.get("filter")!) as unknown }
          : {}),
        ...(url.searchParams.has("sort")
          ? { sort: JSON.parse(url.searchParams.get("sort")!) as unknown }
          : {}),
        ...(url.searchParams.has("first")
          ? { first: Number(url.searchParams.get("first")) }
          : {}),
        ...(url.searchParams.has("after")
          ? { after: url.searchParams.get("after")! }
          : {}),
      });
      return HttpResponse.json(RoastListResponseSchema.parse(restRoastList(parsed)));
    } catch (error) {
      return fail(400, "INVALID_REQUEST", error instanceof Error ? error.message : "Malformed query.");
    }
  }),

  http.post("/api/roasts", async ({ request }) => {
    const parsed = CreateRoastRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    try {
      return HttpResponse.json(
        CreateRoastResponseSchema.parse(restCreateRoast(parsed.data)),
        { status: 201 },
      );
    } catch (error) {
      return fail(422, "INVALID_ACTION", error instanceof Error ? error.message : "Roast creation failed.");
    }
  }),

  http.get("/api/roasts/:roastId", ({ params }) => {
    const roast = restRoastDetail(String(params.roastId));
    return roast
      ? HttpResponse.json(RoastDetailRestSchema.parse(roast))
      : fail(404, "NOT_FOUND", `No roast ${String(params.roastId)}.`);
  }),

  http.patch("/api/roasts/:roastId", async ({ params, request }) => {
    const parsed = PatchRoastRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    try {
      return HttpResponse.json(
        RoastDetailRestSchema.parse(restPatchRoast(String(params.roastId), parsed.data)),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Roast update failed.";
      return fail(/No roast/.test(message) ? 404 : 422, /No roast/.test(message) ? "NOT_FOUND" : "INVALID_ACTION", message);
    }
  }),

  /* -- Green lots: the same authority the planner reads ------------------- */

  http.get("/api/lots", ({ request }) => {
    const url = new URL(request.url);
    try {
      const sort = url.searchParams.has("sort")
        ? GreenLotSortSchema.parse(JSON.parse(url.searchParams.get("sort")!))
        : null;
      return HttpResponse.json(GreenLotListResponseSchema.parse(restLots(sort)));
    } catch (error) {
      return fail(400, "INVALID_REQUEST", error instanceof Error ? error.message : "Malformed lot sort.");
    }
  }),

  http.post("/api/lots", async ({ request }) => {
    const parsed = CreateGreenLotRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    try {
      return HttpResponse.json(
        GreenLotDetailResponseSchema.parse(restCreateLot(parsed.data)),
        { status: 201 },
      );
    } catch (error) {
      return fail(422, "INVALID_ACTION", error instanceof Error ? error.message : "The lot could not be created.");
    }
  }),

  http.get("/api/lots/:lotId", ({ params }) => {
    const found = restLot(String(params.lotId));
    return found
      ? HttpResponse.json(GreenLotDetailResponseSchema.parse(found))
      : fail(404, "NOT_FOUND", `No green lot ${String(params.lotId)}.`);
  }),

  http.patch("/api/lots/:lotId", async ({ params, request }) => {
    const parsed = PatchGreenLotRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    try {
      return HttpResponse.json(
        GreenLotDetailResponseSchema.parse(restPatchLot(String(params.lotId), parsed.data)),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "The lot could not be saved.";
      return fail(
        /No green lot/.test(message) ? 404 : 422,
        /No green lot/.test(message) ? "NOT_FOUND" : "INVALID_ACTION",
        message,
      );
    }
  }),

  /* -- Tasting: one write, and the approval it may carry ------------------ */

  http.get("/api/tasting-notes", () => HttpResponse.json(restTastingNotes())),

  http.post("/api/roasts/:roastId/cupping", async ({ params, request }) => {
    const parsed = RecordCuppingRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      RoastDetailRestSchema.parse(
        restRecordCupping(String(params.roastId), parsed.data),
      ),
    );
  }),

  // The poster shell asks for roasters on every page. Screens still on this mock
  // answer from the real API instead (src/test/real-api.ts); these do not need any.
  http.get("/api/roasters", () => HttpResponse.json([])),

  http.get("/api/machines", () =>
    HttpResponse.json(db.roasters.map(shapeMachine)),
  ),

  http.post("/api/machines", async ({ request }) => {
    const parsed = CreateMachineRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    try {
      const { roaster } = createRoaster({
        name: parsed.data.name,
        type: parsed.data.typeText ?? null,
      });
      const record = db.roasters.find((candidate) => candidate.id === roaster.id)!;
      return HttpResponse.json(shapeMachine(record), { status: 201 });
    } catch (error) {
      return fail(
        422,
        "INVALID_ACTION",
        error instanceof Error ? error.message : "The roaster could not be added.",
      );
    }
  }),

  http.patch("/api/machines/:machineId", async ({ params, request }) => {
    const parsed = PatchMachineRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    const machineId = String(params.machineId);
    if (!db.roasters.some((candidate) => candidate.id === machineId))
      return fail(404, "NOT_FOUND", `No machine ${machineId}.`);
    updateRoaster(machineId, {
      ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
      ...(parsed.data.typeText === undefined ? {} : { type: parsed.data.typeText }),
      ...(parsed.data.active === undefined ? {} : { active: parsed.data.active }),
    });
    const record = db.roasters.find((candidate) => candidate.id === machineId)!;
    return HttpResponse.json(shapeMachine(record));
  }),

  http.delete("/api/machines/:machineId", ({ params }) => {
    const machineId = String(params.machineId);
    if (!db.roasters.some((candidate) => candidate.id === machineId))
      return fail(404, "NOT_FOUND", `No machine ${machineId}.`);
    try {
      deleteRoaster(machineId);
      return HttpResponse.json({ deletedMachineId: machineId });
    } catch (error) {
      // Attached to logged roasts: the answer is retire, not delete.
      return fail(
        422,
        "INVALID_ACTION",
        error instanceof Error ? error.message : "The roaster could not be deleted.",
      );
    }
  }),

  http.get("/api/machines/:machineId/profiles", ({ params }) => {
    const machine = db.roasters.find((r) => r.id === params.machineId);
    if (!machine) return fail(404, "NOT_FOUND", `No machine ${String(params.machineId)}.`);
    // Empty for a machine nobody has authored a profile for — which is a
    // different fact from the machine not existing. A machine added through the
    // catalogue has no authored key, and so no authored profiles at all.
    if (!machine.configKey) return HttpResponse.json([]);
    return HttpResponse.json(
      profileStore
        .forMachineNamed(machine.configKey)
        .map((profile) => shapeProfileSummary(profile, machine.id)),
    );
  }),

  http.get("/api/profiles/:profileId", ({ params }) => {
    const profile = profileStore.byId(String(params.profileId));
    if (!profile)
      return fail(404, "NOT_FOUND", `No batch profile ${String(params.profileId)}.`);
    const machineId = machineIdForProfile(profile.machineId);
    return machineId
      ? HttpResponse.json(shapeProfile(profile, machineId))
      : fail(404, "NOT_FOUND", `No machine owns batch profile ${String(params.profileId)}.`);
  }),

  http.get("/api/plans/starting-points", ({ request }) => {
    const url = new URL(request.url);
    const parsed = StartingPointsRequestSchema.safeParse({
      machineBatchProfileId: url.searchParams.get("machineBatchProfileId") ?? undefined,
      greenLotId: url.searchParams.get("greenLotId") ?? undefined,
    });
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    try {
      return HttpResponse.json(
        StartingPointsResponseSchema.parse(
          startingPointsOperation({
            request: parsed.data,
            repository: planningRepository,
          }),
        ),
      );
    } catch (error) {
      if (error instanceof PlanningNotFoundError)
        return fail(404, "NOT_FOUND", error.message);
      throw error;
    }
  }),

  http.post("/api/plans/resolve", async ({ request }) => {
    const parsed = ResolvePlanRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");

    try {
      const result = resolvePlanOperation({
        request: {
          machineBatchProfileId: parsed.data.machineBatchProfileId,
          greenLotId: parsed.data.greenLotId,
          cupGoal: parsed.data.cupGoal,
          ...(parsed.data.action ? { action: parsed.data.action } : {}),
        },
        repository: planningRepository,
      });
      return HttpResponse.json(ResolvePlanResponseSchema.parse(result));
    } catch (error) {
      if (error instanceof PlanningNotFoundError)
        return fail(404, "NOT_FOUND", error.message);
      if (error instanceof InvalidPlanningActionError)
        return fail(422, "INVALID_ACTION", error.message);
      throw error;
    }
  }),

  http.get("/api/roasts/:roastId/events", ({ params }) => {
    const roastId = String(params.roastId);
    if (!db.roasts.some((roast) => roast.id === roastId))
      return fail(404, "NOT_FOUND", `No roast ${roastId}.`);
    return HttpResponse.json(roastEventStore.forRoast(roastId));
  }),

  /**
   * Record one observed milestone.
   *
   * The route validates and stores. It computes NOTHING about roasting: the
   * offset from charge is the store's, because it is derivation and derivation
   * has one home (§6).
   */
  http.post("/api/roasts/:roastId/events", async ({ params, request }) => {
    const roastId = String(params.roastId);
    if (!db.roasts.some((roast) => roast.id === roastId))
      return fail(404, "NOT_FOUND", `No roast ${roastId}.`);

    const parsed = RecordRoastEventRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(
        400,
        "INVALID_REQUEST",
        parsed.error.issues[0]?.message ?? "Malformed request.",
      );

    try {
      return HttpResponse.json(
        RoastEventSchema.parse(roastEventStore.record(roastId, parsed.data)),
      );
    } catch (error) {
      if (error instanceof RoastEventRefusal)
        return fail(error.code === "NOT_FOUND" ? 404 : 422, error.code, error.message);
      throw error;
    }
  }),

  http.patch("/api/roasts/:roastId/events/:eventId", async ({ params, request }) => {
    const roastId = String(params.roastId);
    const eventId = String(params.eventId);
    if (!db.roasts.some((roast) => roast.id === roastId))
      return fail(404, "NOT_FOUND", `No roast ${roastId}.`);
    if (!roastEventStore.byId(roastId, eventId))
      return fail(404, "NOT_FOUND", `No event ${eventId} on roast ${roastId}.`);

    const parsed = CorrectRoastEventRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(
        400,
        "INVALID_REQUEST",
        parsed.error.issues[0]?.message ?? "Malformed request.",
      );

    try {
      return HttpResponse.json(
        RoastEventSchema.parse(
          roastEventStore.correct(roastId, eventId, parsed.data),
        ),
      );
    } catch (error) {
      if (error instanceof RoastEventRefusal)
        return fail(error.code === "NOT_FOUND" ? 404 : 422, error.code, error.message);
      throw error;
    }
  }),

  http.delete("/api/roasts/:roastId/events/:eventId", ({ params }) => {
    try {
      roastEventStore.retract(String(params.roastId), String(params.eventId));
      return HttpResponse.json(null);
    } catch (error) {
      if (error instanceof RoastEventRefusal)
        return fail(error.code === "NOT_FOUND" ? 404 : 422, error.code, error.message);
      throw error;
    }
  }),

  /* -- Empirical review, deferred work and artifacts ---------------------- */

  http.get("/api/work-items", () =>
    HttpResponse.json(
      DeferredWorkItemSchema.array().parse(empiricalStore.workItems()),
    ),
  ),

  http.get("/api/roasts/:roastId/review", ({ params }) => {
    const roastId = String(params.roastId);
    const review = empiricalStore.reviewFor(roastId);
    return review.outcome
      ? HttpResponse.json(RoastReviewSchema.parse(review))
      : fail(404, "NOT_FOUND", `No roast ${roastId}.`);
  }),

  http.patch("/api/roasts/:roastId/review/execution", async ({ params, request }) => {
    const parsed = SetRoastExecutionRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      RoastEmpiricalOutcomeSchema.parse(
        empiricalStore.service.setExecution(String(params.roastId), parsed.data.execution),
      ),
    );
  }),

  http.post("/api/roasts/:roastId/colour", async ({ params, request }) => {
    const parsed = RecordColourRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      RoastColourMeasurementSchema.parse(
        empiricalStore.service.recordColour(parsed.data.taskId, {
          roastId: String(params.roastId),
          value: parsed.data.value,
          scale: parsed.data.scale,
          device: parsed.data.device ?? null,
          sampleForm: parsed.data.sampleForm,
          measuredAt: parsed.data.measuredAt,
          // A measurement taken by hand on a real roast. Never inherited from
          // whatever the roast record happens to be classified as.
          sourceClassification: "REAL_ARTIFACT",
        }),
      ),
    );
  }),

  http.post("/api/roasts/:roastId/taste", async ({ params, request }) => {
    const parsed = SaveTasteRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      RoastEmpiricalOutcomeSchema.parse(
        empiricalStore.service.saveTaste(
          String(params.roastId),
          {
            descriptive: parsed.data.descriptive as never,
            preference: parsed.data.preference,
          },
          parsed.data.taskId,
        ),
      ),
    );
  }),

  /**
   * Postponing something on purpose.
   *
   * The only way a deferred task is created from the product. Nothing else —
   * logging a roast, marking DROP, leaving a field empty — puts work on this
   * list on the roaster's behalf.
   */
  http.post("/api/work-items", async ({ request }) => {
    const parsed = CreateWorkItemRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      DeferredWorkItemSchema.parse(empiricalStore.service.createWorkItem(parsed.data)),
    );
  }),

  /**
   * Defining an experiment around a plan that was already accepted.
   *
   * Creating one calibrates nothing, promotes nothing, approves nothing and
   * changes no rule a future plan is resolved against.
   */
  http.post("/api/experiments", async ({ request }) => {
    const parsed = CreateExperimentRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      RoastExperimentSchema.parse(
        empiricalStore.service.createExperiment(
          {
            hypothesis: parsed.data.hypothesis,
            baselineRoastId: parsed.data.baselineRoastId,
            intendedChange: parsed.data.intendedChange,
            roastId: parsed.data.roastId ?? null,
            sourceClassification: "REAL_ARTIFACT",
          },
          parsed.data.conclusionTask ?? null,
        ),
      ),
    );
  }),

  http.post("/api/experiments/:experimentId/conclusion", async ({ params, request }) => {
    const parsed = ConcludeExperimentRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      RoastExperimentSchema.parse(
        empiricalStore.service.concludeExperiment(
          String(params.experimentId),
          parsed.data.conclusion,
          parsed.data.conclusionNote ?? null,
          parsed.data.taskId,
        ),
      ),
    );
  }),

  /**
   * A controlled comparison: two roast REFERENCES and a human's assessment.
   *
   * No measured value is copied in, no winner is computed, and saving one
   * promotes no reference and calibrates nothing.
   */
  http.post("/api/comparisons", async ({ request }) => {
    const parsed = CreateComparisonRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      RoastComparisonSchema.parse(
        empiricalStore.service.createComparison(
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
  }),

  /**
   * Reclassifying a roast's evidence — a DELIBERATE act with its own route.
   *
   * Nothing else reaches it: editing a roast, uploading a curve, tasting or
   * adding a note all leave the classification alone. And it touches no event,
   * so confirming that an old roast really happened never turns its legacy
   * timings into live captures.
   */
  http.post("/api/roasts/:roastId/source", async ({ params, request }) => {
    const parsed = AttestRoastSourceRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
    return runEmpirical(() =>
      AttestRoastSourceResponseSchema.parse(
        empiricalStore.service.attestSource(
          String(params.roastId),
          parsed.data.classification,
          parsed.data.note ?? null,
          parsed.data.taskId,
        ),
      ),
    );
  }),

  /**
   * Attaching an artifact — REAL BYTES, over multipart.
   *
   * The bytes are stored first and the row second, so a refusal can never leave
   * metadata pointing at a file that is not there. Storage is all that changed:
   * nothing reads a curve off the image, extracts a temperature, detects a
   * crack or derives a rate of rise from it.
   */
  http.post("/api/roasts/:roastId/attachments", async ({ params, request }) => {
    const url = new URL(request.url);
    const taskId = url.searchParams.get("taskId");
    const parsed = AttachRequestSchema.safeParse({
      kind: url.searchParams.get("kind"),
      ...(taskId ? { taskId } : {}),
    });
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");

    const upload = await readUpload(request);
    return runEmpirical(async () =>
      RoastAttachmentSchema.parse(
        attachmentView(
          await storeAttachment(
            { service: empiricalStore.service, store: mockArtifactStore },
            {
              roastId: String(params.roastId),
              kind: parsed.data.kind,
              fileName: upload.fileName,
              mediaType: upload.mediaType,
              bytes: upload.bytes,
              ...(parsed.data.taskId ? { taskId: parsed.data.taskId } : {}),
            },
          ),
        ),
      ),
    );
  }),

  /** The stored bytes, handed back unchanged. Never a filesystem path. */
  http.get("/api/attachments/:attachmentId/content", async ({ params }) => {
    try {
      const { attachment, bytes } = await readAttachment(
        { service: { attachment: empiricalStore.attachment }, store: mockArtifactStore },
        String(params.attachmentId),
      );
      return HttpResponse.arrayBuffer(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        { headers: { "content-type": attachment.mediaType } },
      );
    } catch (error) {
      return fail(
        404,
        "NOT_FOUND",
        error instanceof Error ? error.message : "No such attachment.",
      );
    }
  }),

  /**
   * The only path to MACHINE_DEFAULT.
   *
   * The route validates and loads. approveCalibration decides — including
   * whether the revision is stale and whether the target addresses anything.
   */
  http.post("/api/profiles/:profileId/calibrations", async ({ params, request }) => {
    const parsed = ApproveCalibrationRequestSchema.safeParse(await request.json());
    if (!parsed.success)
      return fail(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");

    const profile = profileStore.byId(String(params.profileId));
    if (!profile)
      return fail(404, "NOT_FOUND", `No batch profile ${String(params.profileId)}.`);

    try {
      const { profile: next, record } = approveCalibration(profile, {
        revision: parsed.data.revision,
        target: parsed.data.target as CalibrationTarget,
        proposedValue: parsed.data.proposedValue,
        evidenceReviewed: parsed.data.evidenceReviewed as EvidenceReview,
        approvedByUserAt: new Date().toISOString(),
      });
      profileStore.replace(next);
      const machineId = machineIdForProfile(next.machineId);
      return machineId
        ? HttpResponse.json({ profile: shapeProfile(next, machineId), record })
        : fail(404, "NOT_FOUND", `No machine owns batch profile ${next.id}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Calibration refused.";
      // The domain distinguishes these; the transport must not flatten them.
      // A stale revision means reload the review; a bad target means the
      // profile has no such number and reloading will not help.
      return /revision/i.test(message)
        ? fail(409, "STALE_REVISION", message)
        : fail(422, "INVALID_TARGET", message);
    }
  }),
];
