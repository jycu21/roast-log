import { spawn } from "node:child_process";

/**
 * `pnpm dev` — the client and the real local API, one command.
 *
 * Two processes, because that is what actually runs beside the roaster: a
 * SQLite-backed service and a browser talking to it over HTTP. Starting them
 * separately by hand is the version where somebody forgets the API, the page
 * looks fine, and a morning of roasts goes nowhere.
 *
 * The API is bundled first (Node cannot run the extensionless TypeScript
 * directly) and started before Vite, so the proxy has something to reach. If
 * either process dies, the other is stopped: half of this is not a usable
 * application, and a half-running dev environment is how a mock ends up
 * answering for a database.
 */

const run = (command, args, name) => {
  const child = spawn(command, args, {
    stdio: ["ignore", "inherit", "inherit"],
    env: process.env,
    shell: process.platform === "win32",
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;
    console.error(`[dev] ${name} exited (${code ?? signal}). Stopping the rest.`);
    stop(code ?? 1);
  });
  return child;
};

let stopping = false;
const children = [];

const stop = (code) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  process.exit(code);
};

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const build = spawn("pnpm", ["run", "build:api"], {
  stdio: ["ignore", "inherit", "inherit"],
  shell: process.platform === "win32",
});

build.on("exit", (code) => {
  if (code !== 0) {
    console.error("[dev] the API did not build. Not starting the client.");
    process.exit(code ?? 1);
  }
  children.push(run("node", ["dist/api/main.js"], "api"));
  children.push(run("pnpm", ["exec", "vite", ...process.argv.slice(2)], "client"));
});
