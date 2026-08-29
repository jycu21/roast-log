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
  startingPointsOperation,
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
  StartingPointsRequestSchema,
  StartingPointsResponseSchema,
} from "../../src/shared/api/contracts";
import type { SqliteCoreRoastRepository } from "../core/sqlite-roast-repository";
import type { SqliteProfileRepository } from "./sqlite-profile-repository";
import type { AwaitableMethods } from "../awaitable";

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
  core: AwaitableMethods<SqliteCoreRoastRepository>,
  profiles: AwaitableMethods<SqliteProfileRepository>,
) => {
  const machineNamed = async (name: string) =>
    (await core.machines()).find((machine) => machine.name === name) ?? null;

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

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/machines" && request.method === "GET")
      return json((await core.machines()).map(shapeMachine));

    const machineProfiles = path.match(/^\/api\/machines\/([^/]+)\/profiles$/);
    if (machineProfiles && request.method === "GET") {
      const machineId = decodeURIComponent(machineProfiles[1]!);
      const machine = (await core.machines()).find((candidate) => candidate.id === machineId);
      if (!machine) return refuse(404, "NOT_FOUND", `No machine ${machineId}.`);
      // Empty for a machine nobody has authored a profile for — a different
      // fact from the machine not existing.
      return json(
        (await profiles.forMachineNamed(machine.name))
          .map((profile) => shapeSummary(profile, machine.id)),
      );
    }

    const profileMatch = path.match(/^\/api\/profiles\/([^/]+)$/);
    if (profileMatch && request.method === "GET") {
      const profileId = decodeURIComponent(profileMatch[1]!);
      const profile = await profiles.byId(profileId);
      if (!profile) return refuse(404, "NOT_FOUND", `No batch profile ${profileId}.`);
      const machine = await machineNamed(profile.machineId);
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
      const profile = await profiles.byId(profileId);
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
        await profiles.approve(next, record, approvedByUserAt);
        const machine = await machineNamed(next.machineId);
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

    /**
     * ONE repository adapter for both planning routes.
     *
     * The candidate list and the plan resolved from a chosen candidate must see
     * the same roasts under the same rules. Two adapters would be two places
     * for "which roasts exist and what are they" to drift, and a candidate that
     * only one of them believes in is exactly the bug worth designing out.
     */
    const planningRepositoryFor = async (
      profileId: string,
    ): Promise<PlanningRepository> => {
      const [profile, machines, lots, roasts] = await Promise.all([
        profiles.byId(profileId),
        core.machines(),
        core.planningLots(),
        core.planningRoasts(),
      ]);
      return {
        profileById: (id) => (id === profileId ? profile : null),
        machineForProfile: (candidate) => {
          const record = machines.find((machine) => machine.name === candidate.machineId);
          const config = CONFIGS[candidate.machineId];
          return record && config
            ? { ...config, id: record.id, active: record.active }
            : null;
        },
        lotById: (id) => lots.find((lot) => lot.id === id) ?? null,
        lots: () => [...lots],
        roasts: () => [...roasts],
      };
    };

    const refusePlanning = (error: unknown): Response => {
      if (error instanceof PlanningNotFoundError)
        return refuse(404, "NOT_FOUND", error.message);
      if (error instanceof InvalidPlanningActionError)
        return refuse(422, "INVALID_ACTION", error.message);
      throw error;
    };

    /**
     * The previous roasts an operator may borrow from, as a READ.
     *
     * Separate from resolving a plan because it is current state, not a
     * decision: it changes as roasts are logged and cupped, and freezing it
     * into every accepted plan would store a menu nobody chose from beside the
     * choice they actually made.
     */
    if (path === "/api/plans/starting-points" && request.method === "GET") {
      const parsed = StartingPointsRequestSchema.safeParse({
        machineBatchProfileId: url.searchParams.get("machineBatchProfileId") ?? undefined,
        greenLotId: url.searchParams.get("greenLotId") ?? undefined,
      });
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      try {
        return json(
          StartingPointsResponseSchema.parse(
            startingPointsOperation({
              request: parsed.data,
              repository: await planningRepositoryFor(parsed.data.machineBatchProfileId),
            }),
          ),
        );
      } catch (error) {
        return refusePlanning(error);
      }
    }

    if (path === "/api/plans/resolve" && request.method === "POST") {
      const parsed = ResolvePlanRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      try {
        // The awaitable adapter preserves the same authority expressed by the
        // local form: lotById: (id) => core.planningLots(). The snapshot above
        // only makes that repository read available to D1's async binding.
        return json(
          ResolvePlanResponseSchema.parse(
            resolvePlanOperation({
              request: {
                machineBatchProfileId: parsed.data.machineBatchProfileId,
                greenLotId: parsed.data.greenLotId,
                cupGoal: parsed.data.cupGoal,
                ...(parsed.data.action ? { action: parsed.data.action } : {}),
              },
              repository: await planningRepositoryFor(parsed.data.machineBatchProfileId),
            }),
          ),
        );
      } catch (error) {
        return refusePlanning(error);
      }
    }

    return refuse(404, "NOT_FOUND", "No such REST route.");
  };
};
