import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

/**
 * Where the roast log's real data lives.
 *
 * ONE PREDICTABLE PLACE, OUTSIDE THE REPOSITORY. Real roast records must not
 * sit in `src/`, in a fixture directory or under `node_modules`: those are
 * things a checkout replaces. A home-directory folder survives a reinstall, a
 * branch switch and a `rm -rf node_modules`, and it is one directory to copy
 * when backing the log up.
 *
 *   ~/.roast-log/roast-log.sqlite   every roast, event, plan and outcome
 *   ~/.roast-log/artifacts/         the bytes of every uploaded artifact
 *
 * `ROAST_LOG_DATA_DIR` overrides it — which is how tests point at a temporary
 * directory, and how a second machine or a second dataset is run deliberately
 * rather than by accident. The operator never chooses a path to start the app.
 */

export const DEFAULT_DATA_DIR = join(homedir(), ".roast-log");

export interface DataPaths {
  dataDir: string;
  databasePath: string;
  artifactRoot: string;
}

export const resolveDataPaths = (
  override: string | undefined = process.env.ROAST_LOG_DATA_DIR,
): DataPaths => {
  const dataDir = override
    ? isAbsolute(override)
      ? override
      : resolve(process.cwd(), override)
    : DEFAULT_DATA_DIR;
  return {
    dataDir,
    databasePath: join(dataDir, "roast-log.sqlite"),
    artifactRoot: join(dataDir, "artifacts"),
  };
};

/**
 * Create the directories, or fail here.
 *
 * Loudly and early: a service that starts without somewhere to write becomes a
 * service that accepts a roast and loses it.
 */
export const ensureDataPaths = (paths: DataPaths): DataPaths => {
  mkdirSync(paths.dataDir, { recursive: true });
  mkdirSync(paths.artifactRoot, { recursive: true });
  return paths;
};
