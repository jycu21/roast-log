import { z } from "zod";

import {
  API_PATH_ROOT,
  ApiErrorSchema,
  AttestRoastSourceRequestSchema,
  AttestRoastSourceResponseSchema,
  CreateComparisonRequestSchema,
  CreateExperimentRequestSchema,
  CreateGreenLotRequestSchema,
  CreateMachineRequestSchema,
  CreateWorkItemRequestSchema,
  DeleteMachineResponseSchema,
  PatchMachineRequestSchema,
  GreenLotDetailResponseSchema,
  GreenLotListResponseSchema,
  GreenLotSortSchema,
  PatchGreenLotRequestSchema,
  RecordCuppingRequestSchema,
  RoastComparisonSchema,
  ApproveCalibrationRequestSchema,
  ApproveCalibrationResponseSchema,
  CorrectRoastEventRequestSchema,
  MachineBatchProfileSchema,
  MachineBatchProfileSummarySchema,
  MachineSchema,
  RecordRoastEventRequestSchema,
  ResolvePlanRequestSchema,
  ResolvePlanResponseSchema,
  StartingPointsRequestSchema,
  StartingPointsResponseSchema,
  RoastEventSchema,
  AttachRequestSchema,
  ConcludeExperimentRequestSchema,
  DeferredWorkItemSchema,
  RecordColourRequestSchema,
  RoastAttachmentSchema,
  RoastColourMeasurementSchema,
  RoastEmpiricalOutcomeSchema,
  RoastExperimentSchema,
  RoastReviewSchema,
  SetRoastExecutionRequestSchema,
  RoastContextSchema,
  RoastDetailRestSchema,
  WorklistProjectionSchema,
  CreateRoastRequestSchema,
  CreateRoastResponseSchema,
  PatchRoastRequestSchema,
  SaveTasteRequestSchema,
  type AttachRequest,
  type AttestRoastSourceRequest,
  type ConcludeExperimentRequest,
  type CreateComparisonRequest,
  type CreateExperimentRequest,
  type CreateGreenLotRequest,
  type CreateMachineRequest,
  type CreateWorkItemRequest,
  type PatchMachineRequest,
  type GreenLotSort,
  type PatchGreenLotRequest,
  type RecordCuppingRequest,
  type RecordColourRequest,
  type SaveTasteRequest,
  type ApproveCalibrationRequest,
  type CorrectRoastEventRequest,
  type RecordRoastEventRequest,
  type ResolvePlanRequest,
  type StartingPointsRequest,
  type CreateRoastRequest,
  type PatchRoastRequest,
  type SetRoastExecutionRequest,
  CreateRoasterRequestSchema,
  LotListSchema,
  LotSchema,
  PlanListSchema,
  PlanSchema,
  PlanFieldsSchema,
  type PlanFields,
  RoastSummaryListSchema,
  RoastRecordSchema,
  CreateRoastRecordRequestSchema,
  type CreateRoastRecordRequest,
  SaveRoastRecordRequestSchema,
  type SaveRoastRecordRequest,
  SaveCuppingRequestSchema,
  type SaveCuppingRequest,
  LotProfileListSchema,
  SaveLotRequestSchema,
  type LotFields,
  RoasterSchema,
  SaveControlsRequestSchema,
  SaveSizeRequestSchema,
  type SaveControlsRequest,
  type SaveSizeRequest,
} from "./contracts";

/**
 * A thin typed client. Not a cache, not a state manager.
 *
 * It validates every response against the same schema the handler validated
 * the request with, so a drifted field fails HERE with a readable path rather
 * than as `undefined` three components later.
 */

export const API_BASE = API_PATH_ROOT;
const zNull = z.null();

/** A refusal the server explained. Carries the code so callers can branch. */
export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.status = status;
  }
}

const parseOrThrow = <T>(schema: z.ZodType<T>, value: unknown, at: string): T => {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new Error(`${at} did not match its contract: ${result.error.message}`);
  return result.data;
};

const request = async <T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> => {
  // JSON is the default, not the assumption. An artifact upload sends the
  // file's own bytes under the file's own media type, and forcing
  // application/json onto that produces a request the server cannot read and
  // an error that names the wrong thing.
  const binary = init?.body !== undefined && typeof init.body !== "string";
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: binary
      ? { ...(init?.headers ?? {}) }
      : { "content-type": "application/json", ...(init?.headers ?? {}) },
  });

  const body: unknown = await response.json();

  if (!response.ok) {
    // A refusal is structured. "Something went wrong" cannot be acted on, and
    // a stale revision needs a different response from a missing profile.
    const parsed = ApiErrorSchema.safeParse(body);
    throw parsed.success
      ? new ApiRequestError(parsed.data.error.code, parsed.data.error.message, response.status)
      : new ApiRequestError("INVALID_REQUEST", `${response.status} from ${path}`, response.status);
  }

  return parseOrThrow(schema, body, `${init?.method ?? "GET"} ${path}`);
};

export const api = {

  roast: (roastId: string) =>
    request(`/roasts/${encodeURIComponent(roastId)}`, RoastDetailRestSchema),

  roastContext: () => request("/roasts/context", RoastContextSchema),

  /** Server-owned current-work and attention projection. */
  worklist: () => request("/worklist", WorklistProjectionSchema),

  createRoast: async (body: CreateRoastRequest) => {
    const validated = parseOrThrow(CreateRoastRequestSchema, body, "createRoast body");
    return request("/roasts", CreateRoastResponseSchema, {
      method: "POST",
      body: JSON.stringify(validated),
    });
  },

  patchRoast: async (roastId: string, body: PatchRoastRequest) => {
    const validated = parseOrThrow(PatchRoastRequestSchema, body, "patchRoast body");
    return request(`/roasts/${encodeURIComponent(roastId)}`, RoastDetailRestSchema, {
      method: "PATCH",
      body: JSON.stringify(validated),
    });
  },

  /* -- Green lots --------------------------------------------------------- */

  /**
   * The lots, from the same table the planner reads.
   *
   * That sentence is the entire reason these four methods exist. Density,
   * moisture, process and origin are planning inputs, and while the lots screen
   * read them from anywhere else, the number on the screen and the number in
   * the plan could differ with nothing to say so.
   */
  lots: async (sort?: GreenLotSort) => {
    const query = sort
      ? `?sort=${encodeURIComponent(JSON.stringify(parseOrThrow(GreenLotSortSchema, sort, "lots sort")))}`
      : "";
    return request(`/lots${query}`, GreenLotListResponseSchema);
  },

  lot: (lotId: string) =>
    request(`/lots/${encodeURIComponent(lotId)}`, GreenLotDetailResponseSchema),

  createLot: async (body: CreateGreenLotRequest) => {
    const validated = parseOrThrow(CreateGreenLotRequestSchema, body, "createLot body");
    return request("/lots", GreenLotDetailResponseSchema, {
      method: "POST",
      body: JSON.stringify(validated),
    });
  },

  /** Omitted fields are left alone; an explicit null clears the reading. */
  patchLot: async (lotId: string, body: PatchGreenLotRequest) => {
    const validated = parseOrThrow(PatchGreenLotRequestSchema, body, "patchLot body");
    return request(`/lots/${encodeURIComponent(lotId)}`, GreenLotDetailResponseSchema, {
      method: "PATCH",
      body: JSON.stringify(validated),
    });
  },

  /* -- Tasting ------------------------------------------------------------ */

  /**
   * Record one tasting: the score, what it tasted of, and — only when the
   * operator says so — that the roast is worth repeating and is the reference
   * for its coffee.
   *
   * One request, because it is one act. The approval it may carry is what
   * same-lot planning reads, so nothing about it is inferred from the score.
   */
  recordCupping: async (roastId: string, body: RecordCuppingRequest) => {
    const validated = parseOrThrow(
      RecordCuppingRequestSchema,
      body,
      "recordCupping body",
    );
    return request(
      `/roasts/${encodeURIComponent(roastId)}/cupping`,
      RoastDetailRestSchema,
      { method: "POST", body: JSON.stringify(validated) },
    );
  },

  tastingNotes: () => request("/tasting-notes", z.string().array()),

  machines: () => request("/machines", MachineSchema.array()),

  /* -- Green lots, as the poster screens edit them ----------------------- */

  greenLots: () => request("/green-lots", LotListSchema),

  greenLot: (lotId: string) => request(`/green-lots/${encodeURIComponent(lotId)}`, LotSchema),

  createGreenLot: (body: LotFields) =>
    request("/green-lots", LotSchema, {
      method: "POST",
      body: JSON.stringify(parseOrThrow(SaveLotRequestSchema, body, "createGreenLot body")),
    }),

  saveGreenLot: (lotId: string, body: LotFields) =>
    request(`/green-lots/${encodeURIComponent(lotId)}`, LotSchema, {
      method: "PUT",
      body: JSON.stringify(parseOrThrow(SaveLotRequestSchema, body, "saveGreenLot body")),
    }),

  /* -- Plans, recorded roasts, lot profiles ------------------------------- */

  /** One lot's open plans, or every lot's. */
  openPlans: async (lotId?: string) =>
    (await request(lotId === undefined ? "/plans" : `/plans?lotId=${encodeURIComponent(lotId)}`, PlanListSchema)).plans,

  plan: (planId: string) => request(`/plans/${encodeURIComponent(planId)}`, PlanSchema),

  createPlan: (body: PlanFields) =>
    request("/plans", PlanSchema, {
      method: "POST",
      body: JSON.stringify(parseOrThrow(PlanFieldsSchema, body, "createPlan body")),
    }),

  savePlan: (planId: string, body: PlanFields) =>
    request(`/plans/${encodeURIComponent(planId)}`, PlanSchema, {
      method: "PUT",
      body: JSON.stringify(parseOrThrow(PlanFieldsSchema, body, "savePlan body")),
    }),

  roastRecords: async (filter: { lotId?: string } = {}) =>
    (await request(
      filter.lotId === undefined ? "/roast-records" : `/roast-records?lotId=${encodeURIComponent(filter.lotId)}`,
      RoastSummaryListSchema,
    )).roasts,

  /** Quick-recorded roasts still pending their weight or details. */
  draftRoasts: async () => (await request("/roast-records?drafts=1", RoastSummaryListSchema)).roasts,

  roastRecord: (roastId: string) => request(`/roast-records/${encodeURIComponent(roastId)}`, RoastRecordSchema),

  createRoastRecord: (body: CreateRoastRecordRequest) =>
    request("/roast-records", RoastRecordSchema, {
      method: "POST",
      body: JSON.stringify(parseOrThrow(CreateRoastRecordRequestSchema, body, "createRoastRecord body")),
    }),

  saveRoastRecord: (roastId: string, body: SaveRoastRecordRequest) =>
    request(`/roast-records/${encodeURIComponent(roastId)}`, RoastRecordSchema, {
      method: "PUT",
      body: JSON.stringify(parseOrThrow(SaveRoastRecordRequestSchema, body, "saveRoastRecord body")),
    }),

  saveRoastedWeight: (roastId: string, roastedGrams: number | null, requestId = crypto.randomUUID(), revision?: number, notTaken = false) =>
    request(`/roast-records/${encodeURIComponent(roastId)}/roasted-weight`, RoastRecordSchema, {
      method: "PUT",
      body: JSON.stringify({ roastedGrams, requestId, revision, ...(notTaken ? { notTaken } : {}) }),
    }),

  /** Its charge goes back into stock and its plan opens again. */
  deleteRoastRecord: async (roastId: string) => {
    const response = await fetch(`${API_BASE}/roast-records/${encodeURIComponent(roastId)}`, { method: "DELETE" });
    if (response.ok) return;
    const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => undefined));
    throw parsed.success
      ? new ApiRequestError(parsed.data.error.code, parsed.data.error.message, response.status)
      : new ApiRequestError("INVALID_REQUEST", `${response.status} from DELETE roast`, response.status);
  },

  saveCupping: (roastId: string, body: SaveCuppingRequest) =>
    request(`/roast-records/${encodeURIComponent(roastId)}/cupping`, RoastRecordSchema, {
      method: "PUT",
      body: JSON.stringify(parseOrThrow(SaveCuppingRequestSchema, body, "saveCupping body")),
    }),

  saveNextRoast: (roastId: string, nextRoast: string) =>
    request(`/roast-records/${encodeURIComponent(roastId)}/next-roast`, RoastRecordSchema, {
      method: "PUT",
      body: JSON.stringify({ nextRoast }),
    }),

  saveAsProfile: (roastId: string, name: string) =>
    request(`/roast-records/${encodeURIComponent(roastId)}/profile`, RoastRecordSchema, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }),

  saveProfileName: (roastId: string, name: string) =>
    request(`/roast-records/${encodeURIComponent(roastId)}/profile-name`, RoastRecordSchema, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }),

  lotProfiles: async (lotId: string) =>
    (await request(`/lot-profiles?lotId=${encodeURIComponent(lotId)}`, LotProfileListSchema)).profiles,

  /* -- Roasters: controls, sizes, default run sheets ---------------------- */

  roasters: () => request("/roasters", RoasterSchema.array()),

  createRoaster: (name: string) =>
    request("/roasters", RoasterSchema, {
      method: "POST",
      body: JSON.stringify(parseOrThrow(CreateRoasterRequestSchema, { name }, "createRoaster body")),
    }),

  saveRoasterControls: (roasterId: string, body: SaveControlsRequest) =>
    request(`/roasters/${encodeURIComponent(roasterId)}/controls`, RoasterSchema, {
      method: "PUT",
      body: JSON.stringify(parseOrThrow(SaveControlsRequestSchema, body, "saveRoasterControls body")),
    }),

  saveRoasterSize: (roasterId: string, grams: number, body: SaveSizeRequest) =>
    request(`/roasters/${encodeURIComponent(roasterId)}/sizes/${grams}`, RoasterSchema, {
      method: "PUT",
      body: JSON.stringify(parseOrThrow(SaveSizeRequestSchema, body, "saveRoasterSize body")),
    }),

  /** The batch size Record roast starts on, for every coffee. */
  setDefaultSize: (roasterId: string, slotId: string | null) =>
    request(`/roasters/${encodeURIComponent(roasterId)}/default-size`, RoasterSchema, {
      method: "PUT",
      body: JSON.stringify({ slotId }),
    }),

  removeRoasterSize: (roasterId: string, grams: number) =>
    request(`/roasters/${encodeURIComponent(roasterId)}/sizes/${grams}`, RoasterSchema, { method: "DELETE" }),

  /* -- Maintaining the catalogue ------------------------------------------ */

  addMachine: async (body: CreateMachineRequest) => {
    const validated = parseOrThrow(CreateMachineRequestSchema, body, "addMachine body");
    return request("/machines", MachineSchema, {
      method: "POST",
      body: JSON.stringify(validated),
    });
  },

  /** Rename, re-describe, retire or restore. Omitted fields are left alone. */
  patchMachine: async (machineId: string, body: PatchMachineRequest) => {
    const validated = parseOrThrow(PatchMachineRequestSchema, body, "patchMachine body");
    return request(`/machines/${encodeURIComponent(machineId)}`, MachineSchema, {
      method: "PATCH",
      body: JSON.stringify(validated),
    });
  },

  /** Refused for a machine that ran roasts — retire that one instead. */
  deleteMachine: (machineId: string) =>
    request(`/machines/${encodeURIComponent(machineId)}`, DeleteMachineResponseSchema, {
      method: "DELETE",
    }),

  profilesFor: (machineId: string) =>
    request(
      `/machines/${encodeURIComponent(machineId)}/profiles`,
      MachineBatchProfileSummarySchema.array(),
    ),

  profile: (profileId: string) =>
    request(`/profiles/${encodeURIComponent(profileId)}`, MachineBatchProfileSchema),

  resolvePlan: async (body: ResolvePlanRequest) => {
    const validated = parseOrThrow(ResolvePlanRequestSchema, body, "resolvePlan body");
    return request("/plans/resolve", ResolvePlanResponseSchema, {
      method: "POST",
      body: JSON.stringify(validated),
    });
  },

  /**
   * The previous roasts this plan could borrow from.
   *
   * A read, kept apart from `resolvePlan` on purpose: the list is current state
   * and the accepted plan is a record, and the two must not be stored together.
   */
  startingPoints: (body: StartingPointsRequest) => {
    const validated = parseOrThrow(
      StartingPointsRequestSchema,
      body,
      "startingPoints query",
    );
    const query = new URLSearchParams({
      machineBatchProfileId: validated.machineBatchProfileId,
      greenLotId: validated.greenLotId,
    });
    return request(`/plans/starting-points?${query}`, StartingPointsResponseSchema);
  },

  roastEvents: (roastId: string) =>
    request(
      `/roasts/${encodeURIComponent(roastId)}/events`,
      RoastEventSchema.array(),
    ),

  /**
   * Record one observed milestone.
   *
   * The client sends `occurredAt` — a wall-clock time — and NEVER an offset.
   * `atSeconds` is worked out by the server from the roast's own CHARGE, which
   * keeps one derivation in one place and stops two clients disagreeing about
   * what zero was.
   */
  recordRoastEvent: async (roastId: string, body: RecordRoastEventRequest) => {
    const validated = parseOrThrow(
      RecordRoastEventRequestSchema,
      body,
      "recordRoastEvent body",
    );
    return request(
      `/roasts/${encodeURIComponent(roastId)}/events`,
      RoastEventSchema,
      { method: "POST", body: JSON.stringify(validated) },
    );
  },

  /** Correcting a captured event. Not reachable from the active sheet. */
  correctRoastEvent: async (
    roastId: string,
    eventId: string,
    body: CorrectRoastEventRequest,
  ) => {
    const validated = parseOrThrow(
      CorrectRoastEventRequestSchema,
      body,
      "correctRoastEvent body",
    );
    return request(
      `/roasts/${encodeURIComponent(roastId)}/events/${encodeURIComponent(eventId)}`,
      RoastEventSchema,
      { method: "PATCH", body: JSON.stringify(validated) },
    );
  },

  retractRoastEvent: async (roastId: string, eventId: string) =>
    request(
      `/roasts/${encodeURIComponent(roastId)}/events/${encodeURIComponent(eventId)}`,
      zNull,
      { method: "DELETE" },
    ),

  /* -- Empirical review, deferred work and artifacts ---------------------- */

  /** Everything Roast Detail needs beyond the roast's plan and its events. */
  review: (roastId: string) =>
    request(`/roasts/${encodeURIComponent(roastId)}/review`, RoastReviewSchema),

  setRoastExecution: async (roastId: string, body: SetRoastExecutionRequest) => {
    const validated = parseOrThrow(
      SetRoastExecutionRequestSchema,
      body,
      "setRoastExecution body",
    );
    return request(
      `/roasts/${encodeURIComponent(roastId)}/review/execution`,
      RoastEmpiricalOutcomeSchema,
      { method: "PATCH", body: JSON.stringify(validated) },
    );
  },

  workItems: () => request("/work-items", DeferredWorkItemSchema.array()),

  recordColour: async (roastId: string, body: RecordColourRequest) => {
    const validated = parseOrThrow(
      RecordColourRequestSchema,
      body,
      "recordColour body",
    );
    return request(
      `/roasts/${encodeURIComponent(roastId)}/colour`,
      RoastColourMeasurementSchema,
      { method: "POST", body: JSON.stringify(validated) },
    );
  },

  /** Descriptive and preference together — they are saved, never blended. */
  saveTaste: async (roastId: string, body: SaveTasteRequest) => {
    const validated = parseOrThrow(SaveTasteRequestSchema, body, "saveTaste body");
    return request(
      `/roasts/${encodeURIComponent(roastId)}/taste`,
      RoastEmpiricalOutcomeSchema,
      { method: "POST", body: JSON.stringify(validated) },
    );
  },

  concludeExperiment: async (
    experimentId: string,
    body: ConcludeExperimentRequest,
  ) => {
    const validated = parseOrThrow(
      ConcludeExperimentRequestSchema,
      body,
      "concludeExperiment body",
    );
    return request(
      `/experiments/${encodeURIComponent(experimentId)}/conclusion`,
      RoastExperimentSchema,
      { method: "POST", body: JSON.stringify(validated) },
    );
  },

  /**
   * Attach an artifact — REAL BYTES, sent as multipart.
   *
   * The file is a REFERENCE. Storing it durably changes where it lives and
   * nothing else: nothing downstream parses it, reads a curve off it, detects a
   * crack in it or derives any measurement from it.
   */
  attach: async (roastId: string, file: File, body: AttachRequest) => {
    const validated = parseOrThrow(AttachRequestSchema, body, "attach body");
    const params = new URLSearchParams({ kind: validated.kind });
    if (validated.taskId !== undefined) params.set("taskId", validated.taskId);
    return request(
      `/roasts/${encodeURIComponent(roastId)}/attachments?${params.toString()}`,
      RoastAttachmentSchema,
      {
        method: "POST",
        headers: {
          "content-type": file.type || "application/octet-stream",
          // The name travels as a LABEL, encoded so a header cannot be split
          // and so the server never has to guess an encoding. It is stored as
          // metadata and never used to build a path.
          "x-artifact-filename": encodeURIComponent(file.name),
        },
        body: await file.arrayBuffer(),
      },
    );
  },

  /**
   * Define an experiment around a plan that has ALREADY been accepted.
   *
   * Creating one calibrates nothing, promotes nothing and changes no rule. It
   * records that a human decided to test something.
   */
  createExperiment: async (body: CreateExperimentRequest) => {
    const validated = parseOrThrow(
      CreateExperimentRequestSchema,
      body,
      "createExperiment body",
    );
    return request("/experiments", RoastExperimentSchema, {
      method: "POST",
      body: JSON.stringify(validated),
    });
  },

  /**
   * Say what kind of record a roast is. A DELIBERATE act, never a side effect.
   *
   * Confirming that an old roast really happened does not make its legacy
   * timings live captures — those are separate claims and the server keeps them
   * separate.
   */
  attestRoastSource: async (roastId: string, body: AttestRoastSourceRequest) => {
    const validated = parseOrThrow(
      AttestRoastSourceRequestSchema,
      body,
      "attestRoastSource body",
    );
    return request(
      `/roasts/${encodeURIComponent(roastId)}/source`,
      AttestRoastSourceResponseSchema,
      { method: "POST", body: JSON.stringify(validated) },
    );
  },

  /** Postpone something on purpose. Nothing here is created automatically. */
  createWorkItem: async (body: CreateWorkItemRequest) => {
    const validated = parseOrThrow(
      CreateWorkItemRequestSchema,
      body,
      "createWorkItem body",
    );
    return request("/work-items", DeferredWorkItemSchema, {
      method: "POST",
      body: JSON.stringify(validated),
    });
  },

  /**
   * Save a controlled comparison.
   *
   * References two roasts and records a human assessment. It picks no winner of
   * its own, promotes no reference and calibrates nothing. When a task started
   * it, the server completes that task in the SAME transaction.
   */
  createComparison: async (body: CreateComparisonRequest) => {
    const validated = parseOrThrow(
      CreateComparisonRequestSchema,
      body,
      "createComparison body",
    );
    return request("/comparisons", RoastComparisonSchema, {
      method: "POST",
      body: JSON.stringify(validated),
    });
  },

  /**
   * The only path to a machine default.
   *
   * The request is validated CLIENT-SIDE too, so a malformed target fails
   * before the round trip with the field named.
   */
  // `async` deliberately: validating in the argument list threw SYNCHRONOUSLY,
  // so a malformed body failed differently from a network error and callers
  // needed two error paths for one call.
  approveCalibration: async (profileId: string, body: ApproveCalibrationRequest) => {
    const validated = parseOrThrow(
      ApproveCalibrationRequestSchema,
      body,
      "approveCalibration body",
    );
    return request(
      `/profiles/${encodeURIComponent(profileId)}/calibrations`,
      ApproveCalibrationResponseSchema,
      { method: "POST", body: JSON.stringify(validated) },
    );
  },
};
