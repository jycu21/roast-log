import type { z } from "zod";

import {
  ApiErrorSchema,
  ApproveCalibrationRequestSchema,
  ApproveCalibrationResponseSchema,
  MachineBatchProfileSchema,
  MachineBatchProfileSummarySchema,
  MachineSchema,
  ResolvePlanRequestSchema,
  ResolvePlanResponseSchema,
  type ApproveCalibrationRequest,
  type ResolvePlanRequest,
} from "./contracts";

/**
 * A thin typed client. Not a cache, not a state manager.
 *
 * It validates every response against the same schema the handler validated
 * the request with, so a drifted field fails HERE with a readable path rather
 * than as `undefined` three components later.
 */

export const API_BASE = "/api";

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
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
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
  machines: () => request("/machines", MachineSchema.array()),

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
