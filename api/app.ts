import { authoredStartingProfiles } from "../src/entities/roast/batch-profile";
import {
  M10_CONFIG,
  M2_CONFIG,
  PROBAT_P12_CONFIG,
  type Machine,
} from "../src/entities/roast/machine";
import { createRoastEventService } from "../src/entities/roast/roast-event";
import { ApiErrorSchema, HealthSchema } from "../src/shared/api/contracts";
import { createCatalogueRestHandler } from "./catalogue/rest";
import { SqliteProfileRepository } from "./catalogue/sqlite-profile-repository";
import { createCoreRoastRestHandler } from "./core/rest";
import { createCuppingRestHandler } from "./cupping/rest";
import { SqliteCoreRoastRepository } from "./core/sqlite-roast-repository";
import { FilesystemArtifactStore } from "./empirical/artifact-store";
import { createGreenLotRestHandler } from "./lots/rest";
import { SqliteGreenLotRepository } from "./lots/sqlite-lot-repository";
import { createEmpiricalRestHandler } from "./empirical/rest";
import { createEmpiricalService } from "./empirical/service";
import { SqliteEmpiricalRepository } from "./empirical/sqlite-repository";
import { ensureDataPaths, resolveDataPaths, type DataPaths } from "./paths";
import { createRoastEventRestHandler } from "./roast-events/rest";
import { SqliteRoastEventRepository } from "./roast-events/sqlite-repository";
import { createWorklistRestHandler } from "./worklist/rest";

/**
 * THE COMPOSITION ROOT. One database file, one artifact directory, one graph.
 *
 * Everything below this line already existed and is already tested: the
 * repositories, the services, the framework-neutral REST handlers. What was
 * missing was the twenty lines that decide there is exactly ONE of each, point
 * them all at the same two locations, and route a request to the right one.
 * Until that existed the only thing that could actually serve the browser was
 * the mock, which is memory pretending to be a record.
 *
 * This file owns COMPOSITION AND ROUTING and nothing else. No roasting rule, no
 * derivation, no policy about what a plan means or which task a save completes
 * lives here — those belong to the modules underneath, which are mutation
 * tested, and a second copy up here would drift from them silently.
 */

/** The machines the domain knows how to configure. */
const MACHINE_CONFIGS: readonly Machine[] = [M10_CONFIG, M2_CONFIG, PROBAT_P12_CONFIG];

const machineIdFor = (machine: Machine): string =>
  `machine-${machine.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

export interface RoastLogApp {
  handle: (request: Request) => Promise<Response>;
  close: () => void;
  paths: DataPaths;
}

export interface RoastLogAppOptions {
  /** Overrides `ROAST_LOG_DATA_DIR`; tests pass a temporary directory. */
  dataDir?: string;
}

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "content-type": "application/json" } });

const notFound = (message: string) =>
  json(ApiErrorSchema.parse({ error: { code: "NOT_FOUND", message } }), 404);

export const createRoastLogApp = (options: RoastLogAppOptions = {}): RoastLogApp => {
  const paths = ensureDataPaths(resolveDataPaths(options.dataDir));

  /**
   * Order matters exactly once, here.
   *
   * `roasts` and `empirical_roasts` are declared by two migrations — core's,
   * because creation writes both in one transaction, and the empirical layer's,
   * whose declaration carries the CHECK constraints on classification and
   * execution. `CREATE TABLE IF NOT EXISTS` means whichever runs first wins, so
   * the stricter one runs first and the other becomes a no-op.
   */
  const empiricalRepository = new SqliteEmpiricalRepository(paths.databasePath);
  // Before the core repository for the same reason: `green_lots` is declared by
  // both, and this declaration is the fuller one. It also adds the columns that
  // databases created by the older declaration are missing.
  const lots = new SqliteGreenLotRepository(paths.databasePath);
  const core = new SqliteCoreRoastRepository(paths.databasePath);
  const eventRepository = new SqliteRoastEventRepository(paths.databasePath);
  const profiles = new SqliteProfileRepository(paths.databasePath);

  // The machine catalogue and its authored starting profiles are configuration
  // the domain already holds. Seeding is idempotent and never overwrites a
  // calibrated profile — starting the app must not undo an approval.
  for (const machine of MACHINE_CONFIGS)
    core.putMachine({
      id: machineIdFor(machine),
      name: machine.name,
      active: machine.name !== PROBAT_P12_CONFIG.name,
    });
  profiles.seed(authoredStartingProfiles(M10_CONFIG));

  const empiricalService = createEmpiricalService(empiricalRepository);
  const artifacts = new FilesystemArtifactStore(paths.artifactRoot);

  const catalogue = createCatalogueRestHandler(core, profiles);
  const greenLots = createGreenLotRestHandler(lots);
  const worklist = createWorklistRestHandler(core);
  // Spans the roast record and the empirical record on purpose: one tasting is
  // one write, and splitting it would put the operator's approval in one store
  // and what they tasted in another.
  const cupping = createCuppingRestHandler(core, empiricalService, empiricalRepository);
  const roasts = createCoreRoastRestHandler(core);
  const events = createRoastEventRestHandler(createRoastEventService(eventRepository));
  const review = createEmpiricalRestHandler(
    empiricalService,
    empiricalRepository,
    artifacts,
  );

  /**
   * Routing, and only routing.
   *
   * The specific sub-resources of a roast are matched BEFORE the roast itself,
   * because `/api/roasts/:id/events` is an event resource and
   * `/api/roasts/:id` is a roast — and a prefix match would hand the first to
   * the wrong owner.
   */
  const handle = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;

    if (path === "/api/health")
      return json(
        HealthSchema.parse({
          status: "ok",
          dataDir: paths.dataDir,
          databasePath: paths.databasePath,
          artifactRoot: paths.artifactRoot,
          roasts: core.countRoasts(),
        }),
      );

    if (path === "/api/tasting-notes" || /^\/api\/roasts\/[^/]+\/cupping$/.test(path))
      return cupping(request);

    if (path === "/api/worklist") return worklist(request);

    if (/^\/api\/roasts\/[^/]+\/events(\/[^/]+)?$/.test(path)) return events(request);

    if (
      /^\/api\/roasts\/[^/]+\/(review(\/execution)?|colour|taste|source|attachments)$/.test(path) ||
      /^\/api\/attachments\/[^/]+\/content$/.test(path) ||
      path === "/api/work-items" ||
      path === "/api/comparisons" ||
      path === "/api/experiments" ||
      /^\/api\/experiments\/[^/]+\/conclusion$/.test(path)
    )
      return review(request);

    if (
      path === "/api/machines" ||
      /^\/api\/machines\/[^/]+$/.test(path) ||
      /^\/api\/machines\/[^/]+\/profiles$/.test(path) ||
      /^\/api\/profiles\/[^/]+(\/calibrations)?$/.test(path) ||
      path === "/api/plans/resolve" ||
      path === "/api/plans/starting-points"
    )
      return catalogue(request);

    if (path === "/api/lots" || /^\/api\/lots\/[^/]+$/.test(path))
      return greenLots(request);

    if (path === "/api/roasts" || /^\/api\/roasts\/[^/]+$/.test(path))
      return roasts(request);

    return notFound(`No such REST route: ${path}`);
  };

  return {
    handle,
    close: () => {
      // Reverse construction order, so a repository never outlives one that
      // shares its file.
      profiles.close();
      eventRepository.close();
      core.close();
      lots.close();
      empiricalRepository.close();
    },
    paths,
  };
};
