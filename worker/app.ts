import { authoredStartingProfiles } from "../src/entities/roast/batch-profile";
import { M10_CONFIG, M2_CONFIG, PROBAT_P12_CONFIG, type Machine } from "../src/entities/roast/machine";
import { ApiErrorSchema, HealthSchema } from "../src/shared/api/contracts";
import { createCatalogueRestHandler } from "../api/catalogue/rest";
import { createCoreRoastRestHandler } from "../api/core/rest";
import { createCuppingRestHandler } from "../api/cupping/rest";
import { createEmpiricalRestHandler } from "../api/empirical/rest";
import { createGreenLotRestHandler } from "../api/lots/rest";
import { createRoastEventRestHandler } from "../api/roast-events/rest";
import { createWorklistRestHandler } from "../api/worklist/rest";
import { routeOwner, type HandlerOwner } from "../api/routes";
import { createRoasterRepository } from "../api/roasters/repository";
import { createRoasterRestHandler } from "../api/roasters/rest";
import { createLotRepository } from "../api/green-lots/repository";
import { createRoastBookRestHandler, guardRecordWrites } from "../api/roast-book/rest";
import { createRoastBookRepository } from "../api/roast-book/repository";
import { createLotRestHandler } from "../api/green-lots/rest";
import { createD1Store } from "./d1-store";
import { D1CoreRoastRepository } from "./d1-core-roast-repository";
import { D1EmpiricalRepository, createD1EmpiricalService } from "./d1-empirical-repository";
import { D1GreenLotRepository } from "./d1-lot-repository";
import { D1ProfileRepository } from "./d1-profile-repository";
import { D1RoastEventRepository, createD1RoastEventService } from "./d1-roast-event-repository";
import type { Env } from "./env";
import { R2ArtifactStore } from "./r2-artifact-store";

const MACHINES: readonly Machine[] = [M10_CONFIG, M2_CONFIG, PROBAT_P12_CONFIG];
const machineIdFor = (machine: Machine): string =>
  `machine-${machine.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "content-type": "application/json" } });

export interface WorkerRoastLogApp {
  handle(request: Request): Promise<Response>;
}

/** Cloudflare-only composition root: D1 + R2, with no Node imports or startup DDL. */
export const createWorkerRoastLogApp = async (env: Env): Promise<WorkerRoastLogApp> => {
  const core = new D1CoreRoastRepository(env.DB);
  const lots = new D1GreenLotRepository(env.DB);
  const profiles = new D1ProfileRepository(env.DB);
  const empirical = new D1EmpiricalRepository(env.DB);
  const empiricalService = createD1EmpiricalService(empirical);
  const eventService = createD1RoastEventService(new D1RoastEventRepository(env.DB));
  const artifacts = new R2ArtifactStore(env.ARTIFACTS);

  await Promise.all([
    ...MACHINES.map((machine) => core.putMachine({
      id: machineIdFor(machine), name: machine.name,
      active: machine.name !== PROBAT_P12_CONFIG.name,
    })),
    profiles.seed(authoredStartingProfiles(M10_CONFIG)),
  ]);

  const catalogue = createCatalogueRestHandler(core, profiles);
  const greenLots = createGreenLotRestHandler(lots);
  const worklist = createWorklistRestHandler(core);
  const cupping = createCuppingRestHandler(core, empiricalService, empirical);
  const store = createD1Store(env.DB);
  const roasts = guardRecordWrites(store, createCoreRoastRestHandler(core));
  const events = guardRecordWrites(store, createRoastEventRestHandler(eventService));
  const review = createEmpiricalRestHandler(empiricalService, empirical, artifacts);

  const handlers: Record<HandlerOwner, (request: Request) => Promise<Response>> = {
    cupping, worklist, events, review, catalogue, lots: greenLots, roasts,
    roasters: createRoasterRestHandler(createRoasterRepository(store)),
    greenLots: createLotRestHandler(createLotRepository(store)),
    roastBook: createRoastBookRestHandler(createRoastBookRepository(store)),
  };

  return {
    async handle(request: Request): Promise<Response> {
      const path = new URL(request.url).pathname;
      const owner = routeOwner(path);
      if (owner === "health")
        return json(HealthSchema.parse({
          status: "ok", dataDir: "cloudflare", databasePath: "d1:DB",
          artifactRoot: "r2:ARTIFACTS", roasts: await core.countRoasts(),
        }));
      if (owner !== null) return handlers[owner](request);
      return json(ApiErrorSchema.parse({
        error: { code: "NOT_FOUND", message: `No such REST route: ${path}` },
      }), 404);
    },
  };
};
