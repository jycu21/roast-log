import { authoredStartingProfiles } from "../src/entities/roast/batch-profile";
import {
  M10_CONFIG,
  type Machine,
} from "../src/entities/roast/machine";
import { createRoastEventService } from "../src/entities/roast/roast-event";
import { ApiErrorSchema, HealthSchema } from "../src/shared/api/contracts";
import { createCatalogueRestHandler } from "./catalogue/rest";
import { SqliteProfileRepository } from "./catalogue/sqlite-profile-repository";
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
import { routeOwner, type HandlerOwner } from "./routes";
import { DatabaseSync } from "node:sqlite";
import { ROASTER_SCHEMA, ROASTER_SEEDED_COLUMN, WHOLE_GRAMS, createRoasterRepository } from "./roasters/repository";
import { createRoasterRestHandler } from "./roasters/rest";
import { BACKFILL_RECEIVED, LOT_COLUMNS, createLotRepository } from "./green-lots/repository";
import { createLotRestHandler } from "./green-lots/rest";
import { addColumnIfMissing, createSqliteStore, dropColumnIfPresent } from "./sqlite-store";
import { ROAST_BOOK_SCHEMA, ROAST_CORE_COLUMNS, createRoastBookRepository, upgradeRoastPlans } from "./roast-book/repository";
import { createRoastBookRestHandler, guardRecordWrites } from "./roast-book/rest";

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
const MACHINE_CONFIGS: readonly Machine[] = [M10_CONFIG];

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
      active: true,
    });
  profiles.seed(authoredStartingProfiles(M10_CONFIG));

  // Repositories written against the shared store share this one connection.
  const database = new DatabaseSync(paths.databasePath);
  database.exec(ROASTER_SCHEMA);
  database.exec(ROAST_BOOK_SCHEMA);
  upgradeRoastPlans(database);
  addColumnIfMissing(database, "roast_plans", "revision", "ALTER TABLE roast_plans ADD COLUMN revision INTEGER NOT NULL DEFAULT 0");
  for (const [column, type] of ROAST_CORE_COLUMNS)
    addColumnIfMissing(database, "roast_core", column, `ALTER TABLE roast_core ADD COLUMN ${column} ${type}`);
  addColumnIfMissing(database, "machines", "roaster_seeded", ROASTER_SEEDED_COLUMN);
  for (const [column, type] of LOT_COLUMNS) {
    const added = addColumnIfMissing(database, "green_lots", column, `ALTER TABLE green_lots ADD COLUMN ${column} ${type}`);
    if (added && column === "received_grams") database.exec(BACKFILL_RECEIVED);
  }
  // Lots no longer have a short name: migrations/0010_drop_lot_short_name.sql for the Worker.
  dropColumnIfPresent(database, "green_lots", "short_name");
  // Additive upgrade matching 0012_manual_sheets.sql. Preserve every legacy association as unknown.
  for (const [table, column, type] of [
    ["machine_batch_sizes", "slot_id", "TEXT"], ["machines", "config_revision", "INTEGER NOT NULL DEFAULT 0"],
    ["machines", "bt_probe", "TEXT"], ["machines", "controls_verified", "INTEGER NOT NULL DEFAULT 0"],
    ["machine_controls", "allowed_json", "TEXT"], ["roast_plans", "sheet_json", "TEXT"],
    ["roast_core", "sheet_json", "TEXT"], ["roast_core", "intended_grams", "REAL"],
    // 0013_whole_gram_tables.sql
    ["machine_batch_sizes", "revision", "INTEGER NOT NULL DEFAULT 0"], ["machines", "default_slot_id", "TEXT"],
    ["roast_plans", "origin", "TEXT NOT NULL DEFAULT 'USER' CHECK (origin IN ('USER', 'GENERATED'))"],
    ["roast_core", "weight_status", "TEXT CHECK (weight_status IN ('NOT_TAKEN'))"],
    // 0014_profile_names.sql
    ["lot_profiles", "name", "TEXT"], ["roast_plans", "name", "TEXT"],
    // 0015_roast_profile_name.sql
    ["roast_core", "profile_name", "TEXT"],
    // 0016_plan_targets.sql
    ["roast_plans", "targets_json", "TEXT"],
    // 0020_plan_milestones.sql
    ["roast_plans", "milestones_json", "TEXT"],
    // 0021_skip_cupping.sql
    ["roast_core", "skip_cupping", "INTEGER NOT NULL DEFAULT 0 CHECK (skip_cupping IN (0, 1))"],
    // 0022_cupping_draft.sql
    ["roast_core", "cupping_draft_json", "TEXT"],
  ] as const) addColumnIfMissing(database, table, column, `ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  database.exec(`UPDATE machine_batch_sizes SET slot_id = lower(hex(randomblob(16))) WHERE slot_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS machine_slots_by_id ON machine_batch_sizes(slot_id);`);
  database.exec(WHOLE_GRAMS);
  // 0017_roast_level_scale.sql: saved roast levels move to the closest level on the new scale.
  database.exec(`UPDATE roast_core
    SET cupping_json = json_set(cupping_json, '$.verdict', CASE json_extract(cupping_json, '$.verdict')
      WHEN 'TOO_LIGHT' THEN 'ULTRA_LIGHT' WHEN 'SLIGHTLY_LIGHT' THEN 'LIGHT' WHEN 'RIGHT' THEN 'MEDIUM' WHEN 'SLIGHTLY_DARK' THEN 'MEDIUM_DARK' END)
    WHERE cupping_json IS NOT NULL
      AND json_extract(cupping_json, '$.verdict') IN ('TOO_LIGHT', 'SLIGHTLY_LIGHT', 'RIGHT', 'SLIGHTLY_DARK');`);
  // 0019_drop_sample_roasters.sql: the example roasters go unless something names them.
  database.exec(`DELETE FROM machines
    WHERE id IN ('machine-kaleido-m2', 'machine-probat-p12')
      AND NOT EXISTS (SELECT 1 FROM roast_core WHERE roaster_id = machines.id)
      AND NOT EXISTS (SELECT 1 FROM roast_plans WHERE roaster_id = machines.id)
      AND NOT EXISTS (SELECT 1 FROM lot_profiles WHERE roaster_id = machines.id);`);
  const store = createSqliteStore(database);

  const empiricalService = createEmpiricalService(empiricalRepository);
  const artifacts = new FilesystemArtifactStore(paths.artifactRoot);

  const catalogue = createCatalogueRestHandler(core, profiles);
  const greenLots = createGreenLotRestHandler(lots);
  const worklist = createWorklistRestHandler(core);
  // Spans the roast record and the empirical record on purpose: one tasting is
  // one write, and splitting it would put the operator's approval in one store
  // and what they tasted in another.
  const cupping = createCuppingRestHandler(core, empiricalService, empiricalRepository);
  const events = guardRecordWrites(store, createRoastEventRestHandler(createRoastEventService(eventRepository)));
  const review = createEmpiricalRestHandler(
    empiricalService,
    empiricalRepository,
    artifacts,
  );

  const handlers: Record<HandlerOwner, (request: Request) => Promise<Response>> = {
    cupping,
    worklist,
    events,
    review,
    catalogue,
    lots: greenLots,
    roasters: createRoasterRestHandler(createRoasterRepository(store)),
    greenLots: createLotRestHandler(createLotRepository(store)),
    roastBook: createRoastBookRestHandler(createRoastBookRepository(store)),
  };

  const handle = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;

    const owner = routeOwner(path);
    if (owner === "health")
      return json(
        HealthSchema.parse({
          status: "ok",
          dataDir: paths.dataDir,
          databasePath: paths.databasePath,
          artifactRoot: paths.artifactRoot,
          roasts: core.countRoasts(),
        }),
      );
    if (owner !== null) return handlers[owner](request);

    return notFound(`No such REST route: ${path}`);
  };

  return {
    handle,
    close: () => {
      // Reverse construction order, so a repository never outlives one that
      // shares its file.
      database.close();
      profiles.close();
      eventRepository.close();
      core.close();
      lots.close();
      empiricalRepository.close();
    },
    paths,
  };
};
