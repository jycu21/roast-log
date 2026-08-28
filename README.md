# Roast log

A roast log for one roastery: plan a roast against a machine batch profile, run
it, record what actually happened, taste it, compare it, and keep the evidence.

Everything runs locally. There is no cloud service, no account and no telemetry.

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
| Roasts, events, plans, outcomes, artifacts, tastings, green lots | **real** — SQLite and the artifact directory | mocked in memory |
| Roasters, Todo current-work/attention views | mocked in memory | mocked in memory |
| Survives a reload or a restart | yes | no |
| Needs the API running | yes | no |

Mock mode exists for working on the UI with no backend. It saves nothing, and
the browser console says so on every load.

**The mock never answers `/api`.** In the default mode the browser registers the
GraphQL mock only, so a failing API looks like a failing API rather than being
quietly answered by memory. There is no fallback, deliberately.

The screens still on GraphQL — roasters and the Todo board's current-work and
attention views — have no durable backend yet. **What you enter there is not
saved.** Durable deferred work and recently cupped roasts on the Todo page
already come from REST. Everything the roast log is actually for (the log,
quick entry, the run sheet, roast detail, green lots, cupping, comparisons,
artifacts and deferred work) is REST and is real.

## Running the API on its own

```sh
pnpm api
```

Builds the API bundle and runs it. Useful for a health check, a backup, or
pointing something else at the log.

## Tests

```sh
pnpm verify     # lint, boundaries, types, tests, codegen, build
pnpm test       # tests only
```

Tests never touch `~/.roast-log`: every one that needs persistence creates a
temporary directory and deletes it afterwards.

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
scripts/dev.mjs both processes, one command
docs/           the decisions behind all of it
```
