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
  FIRST_ROAST_HEURISTICS,
  InvalidPlanningActionError,
  PlanningNotFoundError,
  resolvePlanOperation,
  startingPointsOperation,
  type PlanningRepository,
} from "../../src/features/roasts/lib/resolve-plan-operation";
import {
  ApiErrorSchema,
  ApproveCalibrationRequestSchema,
  CreateMachineRequestSchema,
  MachineBatchProfileSchema,
  MachineBatchProfileSummarySchema,
  MachineSchema,
  PatchMachineRequestSchema,
  ResolvePlanRequestSchema,
  ResolvePlanResponseSchema,
  StartingPointsRequestSchema,
  StartingPointsResponseSchema,
} from "../../src/shared/api/contracts";
import type {
  CoreMachineRow,
  SqliteCoreRoastRepository,
} from "../core/sqlite-roast-repository";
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

/** Same id shape the lot repository uses, for the same reason: legible keys. */
const slugify = (value: string): string =>
  value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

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
  /**
   * The machine an authored profile belongs to. Profiles are filed under the
   * configuration key, so this must not match on the display name — renaming a
   * machine would otherwise orphan every profile it owns.
   */
  const machineForConfigKey = async (key: string) =>
    (await core.machines()).find((machine) => machine.configKey === key) ?? null;

  /**
   * Authored configuration is keyed by `configKey`, NOT by the display name.
   * They start out the same and stop being the same the moment somebody renames
   * a machine — at which point looking the config up by name would hand back an
   * empty machine with no traits, no channels and no plans.
   */
  const shapeMachine = (record: CoreMachineRow) => {
    const config = record.configKey ? CONFIGS[record.configKey] : undefined;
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
      // The catalogue's own text wins: on an authored machine it is null unless
      // somebody edited it, and on an added one it is the only Type there is.
      legacyTypeText: record.typeText ?? config?.legacyTypeText ?? null,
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

    /**
     * Adding a machine.
     *
     * The id is derived from the name the way lot ids are, with the clock as
     * the tiebreak, so two machines called the same thing cannot collide on a
     * primary key.
     */
    if (path === "/api/machines" && request.method === "POST") {
      const parsed = CreateMachineRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      const id = `roaster-${slugify(parsed.data.name) || Date.now()}`;
      if ((await core.machines()).some((machine) => machine.id === id))
        return refuse(422, "INVALID_ACTION", `A roaster called ${parsed.data.name} already exists.`);
      try {
        await core.createMachine({
          id,
          name: parsed.data.name,
          typeText: parsed.data.typeText ?? null,
        });
      } catch (error) {
        return refuse(
          422,
          "INVALID_ACTION",
          error instanceof Error ? error.message : "The roaster could not be added.",
        );
      }
      const created = (await core.machines()).find((machine) => machine.id === id);
      return created
        ? json(shapeMachine(created), 201)
        : refuse(404, "NOT_FOUND", `No machine ${id}.`);
    }

    const machineMatch = path.match(/^\/api\/machines\/([^/]+)$/);
    if (machineMatch && (request.method === "PATCH" || request.method === "DELETE")) {
      const machineId = decodeURIComponent(machineMatch[1]!);

      if (request.method === "DELETE") {
        try {
          await core.deleteMachine(machineId);
          // A body rather than 204: every other route on this transport answers
          // in JSON, and the client parses one answer shape.
          return json({ deletedMachineId: machineId });
        } catch (error) {
          const message = error instanceof Error ? error.message : "The roaster could not be deleted.";
          // "It ran roasts" and "it does not exist" are different answers, and
          // the first one is advice: retire it.
          return message.startsWith("No machine")
            ? refuse(404, "NOT_FOUND", message)
            : refuse(422, "INVALID_ACTION", message);
        }
      }

      const parsed = PatchMachineRequestSchema.safeParse(await parseBody(request));
      if (!parsed.success)
        return refuse(400, "INVALID_REQUEST", parsed.error.issues[0]?.message ?? "Malformed request.");
      try {
        await core.updateMachine(machineId, {
          ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
          ...(parsed.data.typeText === undefined
            ? {}
            : { typeText: parsed.data.typeText }),
          ...(parsed.data.active === undefined ? {} : { active: parsed.data.active }),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "The roaster could not be saved.";
        return message.startsWith("No machine")
          ? refuse(404, "NOT_FOUND", message)
          : refuse(422, "INVALID_ACTION", message);
      }
      const saved = (await core.machines()).find((machine) => machine.id === machineId);
      return saved
        ? json(shapeMachine(saved))
        : refuse(404, "NOT_FOUND", `No machine ${machineId}.`);
    }

    const machineProfiles = path.match(/^\/api\/machines\/([^/]+)\/profiles$/);
    if (machineProfiles && request.method === "GET") {
      const machineId = decodeURIComponent(machineProfiles[1]!);
      const machine = (await core.machines()).find((candidate) => candidate.id === machineId);
      if (!machine) return refuse(404, "NOT_FOUND", `No machine ${machineId}.`);
      // Empty for a machine nobody has authored a profile for — a different
      // fact from the machine not existing. A machine added through the
      // catalogue has no configuration key and so has no authored profiles at
      // all; it is not merely one whose profiles have not been written yet.
      if (!machine.configKey) return json([]);
      return json(
        (await profiles.forMachineNamed(machine.configKey))
          .map((profile) => shapeSummary(profile, machine.id)),
      );
    }

    const profileMatch = path.match(/^\/api\/profiles\/([^/]+)$/);
    if (profileMatch && request.method === "GET") {
      const profileId = decodeURIComponent(profileMatch[1]!);
      const profile = await profiles.byId(profileId);
      if (!profile) return refuse(404, "NOT_FOUND", `No batch profile ${profileId}.`);
      const machine = await machineForConfigKey(profile.machineId);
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
        const machine = await machineForConfigKey(next.machineId);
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
          const record = machines.find(
            (machine) => machine.configKey === candidate.machineId,
          );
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
              // Keep the historical reference reader, but stop before a green
              // decision or a measurement-based history vote can run.
              heuristics: {
                "generic-v1": {
                  ...FIRST_ROAST_HEURISTICS["generic-v1"]!,
                  choose: () => {
                    throw new InvalidPlanningActionError("Unsupported policy. Use Plan to choose a reference or write a manual sheet.");
                  },
                },
              },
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
