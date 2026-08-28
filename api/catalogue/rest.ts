import type {
  CalibrationTarget,
  MachineBatchProfile,
} from "../../src/entities/roast/batch-profile";
import {
  approveCalibration,
  type EvidenceReview,
} from "../../src/entities/roast/batch-profile-store";
import {
  M10_CONFIG,
  M2_CONFIG,
  PROBAT_P12_CONFIG,
  type Machine,
} from "../../src/entities/roast/machine";
import {
  InvalidPlanningActionError,
  PlanningNotFoundError,
  resolvePlanOperation,
  type PlanningRepository,
} from "../../src/features/roasts/lib/resolve-plan-operation";
import {
  ApiErrorSchema,
  ApproveCalibrationRequestSchema,
  MachineBatchProfileSchema,
  MachineBatchProfileSummarySchema,
  MachineSchema,
  ResolvePlanRequestSchema,
  ResolvePlanResponseSchema,
} from "../../src/shared/api/contracts";
import type { SqliteCoreRoastRepository } from "../core/sqlite-roast-repository";
import type { SqliteProfileRepository } from "./sqlite-profile-repository";

/**
 * Machines, batch profiles, plan resolution and calibration approval.
 *
 * The same boring shape as the other boundaries: parse, call the domain, map
 * the answer. `resolvePlanOperation` and `approveCalibration` decide
 * everything — which prior applies, what a target addresses, whether a revision
 * is stale — and a route restating any of it would become a second place for
 * the rules to drift.
 *
 * ONE WART IS CARRIED DELIBERATELY. Authored configuration keys a profile to
 * its machine by NAME (`Kaleido M10:800`), while the wire and the database use
 * the machine's id. The mapping happens here, explicitly, rather than by
 * renaming authored fixtures that every existing test and plan snapshot
 * already refers to.
 */

const CONFIGS: Record<string, Machine | undefined> = {
  [M10_CONFIG.name]: M10_CONFIG,
  [M2_CONFIG.name]: M2_CONFIG,
  [PROBAT_P12_CONFIG.name]: PROBAT_P12_CONFIG,
};

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "content-type": "application/json" } });

type Code = "NOT_FOUND" | "INVALID_REQUEST" | "INVALID_ACTION" | "STALE_REVISION" | "INVALID_TARGET";

const refuse = (status: number, code: Code, message: string) =>
  json(ApiErrorSchema.parse({ error: { code, message } }), status);

const parseBody = async (request: Request): Promise<unknown> => {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
};

export const createCatalogueRestHandler = (
  core: SqliteCoreRoastRepository,
  profiles: SqliteProfileRepository,
) => {
  const machineNamed = (name: string) =>
    core.machines().find((machine) => machine.name === name) ?? null;

  const shapeMachine = (record: {
    id: string;
    name: string;
    active: boolean;
    lastUsedAt: string | null;
    roastCount: number;
  }) => {
    const config = CONFIGS[record.name];
    return MachineSchema.parse({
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
      lastUsedAt: record.lastUsedAt,
      roastCount: record.roastCount,
    });
  };

  const shapeSummary = (profile: MachineBatchProfile, machineId: string) =>
    MachineBatchProfileSummarySchema.parse({
      id: profile.id,
      machineId,
      nominalBatchSizeG: profile.nominalBatchSizeG,
      revision: profile.revision,
      firstRoastHeuristicId: profile.firstRoastHeuristicId,
    });

  const shapeProfile = (profile: MachineBatchProfile, machineId: string) =>
    MachineBatchProfileSchema.parse({ ...profile, machineId });

  /**
   * What planning is allowed to see: profiles, machines, lots and the roasts
   * already logged. All of it read from the one database.
   */
  const planningRepository: PlanningRepository = {
    profileById: (id) => profiles.byId(id),
    machineForProfile: (profile) => {
      const record = machineNamed(profile.machineId);
      const config = CONFIGS[profile.machineId];
      return record && config
        ? { ...config, id: record.id, active: record.active }
        : null;
    },
    lotById: (id) => core.planningLots().find((lot) => lot.id === id) ?? null,
    lots: () => [...core.planningLots()],
    roasts: () => [...core.planningRoasts()],
  };

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/machines" && request.method === "GET")
      return json(core.machines().map(shapeMachine));

    const machineProfiles = path.match(/^\/api\/machines\/([^/]+)\/profiles$/);
    if (machineProfiles && request.method === "GET") {
      const machineId = decodeURIComponent(machineProfiles[1]!);
      const machine = core.machines().find((candidate) => candidate.id === machineId);
      if (!machine) return refuse(404, "NOT_FOUND", `No machine ${machineId}.`);
      // Empty for a machine nobody has authored a profile for — a different
      // fact from the machine not existing.
      return json(
        profiles
          .forMachineNamed(machine.name)
          .map((profile) => shapeSummary(profile, machine.id)),
      );
    }

    const profileMatch = path.match(/^\/api\/profiles\/([^/]+)$/);
    if (profileMatch && request.method === "GET") {
      const profileId = decodeURIComponent(profileMatch[1]!);
      const profile = profiles.byId(profileId);
      if (!profile) return refuse(404, "NOT_FOUND", `No batch profile ${profileId}.`);
      const machine = machineNamed(profile.machineId);
      return machine
        ? json(shapeProfile(profile, machine.id))
        : refuse(404, "NOT_FOUND", `No machine owns batch profile ${profileId}.`);
    }

    const calibrations = path.match(/^\/api\/profiles\/([^/]+)\/calibrations$/);
    if (calibrations && request.method === "POST") {
      const parsed = ApproveCalibrationRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      const profileId = decodeURIComponent(calibrations[1]!);
      const profile = profiles.byId(profileId);
      if (!profile) return refuse(404, "NOT_FOUND", `No batch profile ${profileId}.`);

      const approvedByUserAt = new Date().toISOString();
      try {
        const { profile: next, record } = approveCalibration(profile, {
          revision: parsed.data.revision,
          target: parsed.data.target as CalibrationTarget,
          proposedValue: parsed.data.proposedValue,
          evidenceReviewed: parsed.data.evidenceReviewed as EvidenceReview,
          approvedByUserAt,
        });
        profiles.approve(next, record, approvedByUserAt);
        const machine = machineNamed(next.machineId);
        return machine
          ? json({ profile: shapeProfile(next, machine.id), record })
          : refuse(404, "NOT_FOUND", `No machine owns batch profile ${next.id}.`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Calibration refused.";
        // The domain distinguishes these; the transport must not flatten them.
        // A stale revision means reload the review; a bad target means the
        // profile has no such number and reloading will not help.
        return /revision/i.test(message)
          ? refuse(409, "STALE_REVISION", message)
          : refuse(422, "INVALID_TARGET", message);
      }
    }

    if (path === "/api/plans/resolve" && request.method === "POST") {
      const parsed = ResolvePlanRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      try {
        return json(
          ResolvePlanResponseSchema.parse(
            resolvePlanOperation({
              request: {
                machineBatchProfileId: parsed.data.machineBatchProfileId,
                greenLotId: parsed.data.greenLotId,
                cupGoal: parsed.data.cupGoal,
                ...(parsed.data.action ? { action: parsed.data.action } : {}),
              },
              repository: planningRepository,
            }),
          ),
        );
      } catch (error) {
        if (error instanceof PlanningNotFoundError)
          return refuse(404, "NOT_FOUND", error.message);
        if (error instanceof InvalidPlanningActionError)
          return refuse(422, "INVALID_ACTION", error.message);
        throw error;
      }
    }

    return refuse(404, "NOT_FOUND", "No such REST route.");
  };
};
