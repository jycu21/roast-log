import { http, HttpResponse } from "msw";

import {
  approveCalibration,
  type EvidenceReview,
} from "../../entities/roast/batch-profile-store";
import type { CalibrationTarget } from "../../entities/roast/batch-profile";
import {
  M10_CONFIG,
  M2_CONFIG,
  PROBAT_P12_CONFIG,
  type Machine,
} from "../../entities/roast/machine";
import {
  ApproveCalibrationRequestSchema,
  type ApiError,
} from "../../shared/api/contracts";
import { db, profileStore } from "../db";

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

const shapeMachine = (record: { id: string; name: string; active: boolean }) => {
  const config = CONFIGS[record.name];
  return {
    id: record.id,
    name: record.name,
    // Null for a machine nobody has configured a rule for. It still logs roasts.
    firstRoastHeuristicId: config?.firstRoastHeuristicId ?? null,
    active: record.active,
    controlChannels: config?.controlChannels ?? [],
    sensors: config?.sensors ?? [],
  };
};

const shapeProfile = (p: {
  id: string;
  machineId: string;
  nominalBatchSizeG: number;
  revision: number;
  firstRoastHeuristicId: string | null;
}) => ({
  id: p.id,
  machineId: p.machineId,
  nominalBatchSizeG: p.nominalBatchSizeG,
  revision: p.revision,
  firstRoastHeuristicId: p.firstRoastHeuristicId,
});

export const restHandlers = [
  http.get("/api/machines", () =>
    HttpResponse.json(db.roasters.map(shapeMachine)),
  ),

  http.get("/api/machines/:machineId/profiles", ({ params }) => {
    const machine = db.roasters.find((r) => r.id === params.machineId);
    if (!machine) return fail(404, "NOT_FOUND", `No machine ${String(params.machineId)}.`);
    // Empty for a machine nobody has authored a profile for — which is a
    // different fact from the machine not existing.
    return HttpResponse.json(profileStore.forMachineNamed(machine.name).map(shapeProfile));
  }),

  http.get("/api/profiles/:profileId", ({ params }) => {
    const profile = profileStore.byId(String(params.profileId));
    return profile
      ? HttpResponse.json(shapeProfile(profile))
      : fail(404, "NOT_FOUND", `No batch profile ${String(params.profileId)}.`);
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
      return HttpResponse.json({ profile: shapeProfile(next), record });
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
