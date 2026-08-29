# Roast log

A roast log for one roastery: plan a roast against a machine batch profile, run
it, record what actually happened, taste it, compare it, and keep the evidence.

The verified development runtime remains local. Production is a separate
Cloudflare deployment adapter; there is no local/cloud synchronization and no
telemetry.

## Architecture

Local and test:

```text
React → Node HTTP API → SQLite → FilesystemArtifactStore
```

Production:

```text
React static assets + Worker (one Workers deployment) → D1 + private R2
```

SQLite is development/test authority. D1 is production authority. Neither
copies into, merges with, or falls back to the other.

## Run it

```sh
pnpm install
pnpm dev
```

That starts two things and prints where the data is:

- the **local API** — SQLite plus a real artifact directory, on `http://127.0.0.1:8787`
- the **client** — Vite, on `http://localhost:5173`, forwarding `/api` to the API

If the API cannot start, the client is stopped too. A half-running roast log is
how a morning's work ends up in memory.

## Where your data lives

```
~/.roast-log/
  roast-log.sqlite     every roast, event, plan, outcome, comparison, work item
  artifacts/           the bytes of every uploaded file, addressed by content
```

Set `ROAST_LOG_DATA_DIR` to put it somewhere else — a second dataset, an
external disk, a scratch directory for trying things out:

```sh
ROAST_LOG_DATA_DIR=/Volumes/roastery/roast-log pnpm dev
```

`ROAST_LOG_PORT` moves the API off 8787.

### Backing it up

Copy the directory. That is the whole backup:

```sh
cp -R ~/.roast-log ~/Backups/roast-log-$(date +%Y-%m-%d)
```

Do it with the API stopped, or the SQLite file may be copied mid-write. To back
up while it is running, use SQLite's own copy instead:

```sh
sqlite3 ~/.roast-log/roast-log.sqlite ".backup '/tmp/roast-log.sqlite'"
cp -R ~/.roast-log/artifacts /tmp/roast-log-artifacts
```

Restoring is the reverse: stop the API, put the directory back, start it.

### Is it running?

```sh
curl -s http://127.0.0.1:8787/api/health
```

```json
{
  "status": "ok",
  "dataDir": "/Users/you/.roast-log",
  "databasePath": "/Users/you/.roast-log/roast-log.sqlite",
  "artifactRoot": "/Users/you/.roast-log/artifacts",
  "roasts": 42
}
```

It names the database it is actually serving, which is the question worth
answering when a roast is not where you expected it.

## Real mode and mock mode

| | `pnpm dev` (default) | `VITE_USE_MOCK_API=true pnpm dev:client` |
|---|---|---|
| All product data, including machines, Todo projections and deferred work | **real** — SQLite and the artifact directory | mocked in memory |
| Survives a reload or a restart | yes | no |
| Needs the API running | yes | no |

Mock mode exists for working on the UI with no backend. It saves nothing, and
the browser console says so on every load.

**The default registers no mocks.** Every `/api` request reaches the local HTTP
service, so a failing API looks like a failing API rather than being quietly
answered by memory. Explicit mock mode registers the same REST contracts the
real application serves; there is no mixed or fallback authority.

## Running the API on its own

```sh
pnpm api
```

Builds the API bundle and runs it. Useful for a health check, a backup, or
pointing something else at the log.

## Tests

```sh
pnpm verify     # local verification plus Workers/D1/R2 runtime test and dry-run
pnpm test       # tests only
pnpm test:worker # real local Workers runtime with isolated local D1 and R2
```

Tests never touch `~/.roast-log`: every one that needs persistence creates a
temporary directory and deletes it afterwards.

Cloudflare setup, deployment, migrations, local Worker development, and
backup/export are documented in [docs/cloudflare-deployment.md](docs/cloudflare-deployment.md).

## Layout

```
src/            the client — entities, features, routes, and the typed REST client
api/            the local service
  app.ts        the composition root: one database, one artifact store, one graph
  server.ts     the Node HTTP server
  main.ts       the entry point `pnpm api` runs
  core/         roasts: list, detail, creation, edits
  roast-events/ what happened, and when
  empirical/    outcomes, experiments, comparisons, artifacts, deferred work
  cupping/      tastings, and the approval the planner reads
  lots/         green lots — the authority the planner reads
  catalogue/    machines, batch profiles, plan resolution, calibration
  worklist/     current work and attention read model
scripts/dev.mjs both processes, one command
worker/         Cloudflare-only composition root and D1/R2 adapters
migrations/     forward-only D1 SQL migrations
docs/           the decisions behind all of it
```
