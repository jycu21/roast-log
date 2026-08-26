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
    legacyTypeText: config?.legacyTypeText ?? null,
    active: record.active,
    controlChannels: config?.controlChannels ?? [],
    sensors: config?.sensors ?? [],
    lastUsedAt: lastUsedAt ? `${lastUsedAt}T09:00:00.000Z` : null,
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
  db.roasters.find((machine) => machine.name === profileMachineId)?.id ?? null;

const shapeProfile = (profile: MachineBatchProfile, machineId: string) => ({
  ...profile,
  // See shapeProfileSummary: the transport exposes identity, not a display
  // name embedded in authored configuration.
  machineId,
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
    return HttpResponse.json(
      profileStore
        .forMachineNamed(machine.name)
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
