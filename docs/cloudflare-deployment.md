# Cloudflare production deployment

This milestone adds a production adapter. It does not replace the local
runtime and it does not synchronize the two authorities.

## Runtime ownership

| Environment | HTTP/runtime | relational authority | artifact bytes |
|---|---|---|---|
| Local development and ordinary tests | Node HTTP API | SQLite | `FilesystemArtifactStore` |
| Production | Cloudflare Worker | D1 | private R2 through `R2ArtifactStore` |
| Workers integration tests | local Workers runtime | isolated local D1 | isolated local R2 |

The Worker composition root is `worker/app.ts`. It composes the existing REST,
application, and domain boundaries with D1 and R2 adapters. `api/app.ts` remains
the Node/SQLite/filesystem composition root.

R2 has no public bucket URL or custom domain in this configuration. A browser
can only retrieve an attachment through `/api/attachments/:id/content`, where
the application resolves its immutable metadata and private storage key.

R2 rollback is deliberately conservative. If a newly uploaded object cannot be
attached, the Worker retains those unreferenced content-addressed bytes rather
than deleting immediately: another request may already have adopted the same
hash and committed metadata. This can leave a harmless orphan, but it cannot
turn a successful attachment into missing evidence. There is no runtime garbage
collector or automatic synchronization process.

## One-time production provisioning

Provisioning is an operator action. Neither Worker startup nor CI creates a
database or bucket.

1. Authenticate locally with an account authorized for the production account:

   ```sh
   pnpm exec wrangler login
   ```

2. Create the production D1 database and private R2 bucket explicitly:

   ```sh
   pnpm exec wrangler d1 create roast-log
   pnpm exec wrangler r2 bucket create roast-log-artifacts
   ```

3. Copy the D1 database UUID printed by the first command into
   `d1_databases[0].database_id` in `wrangler.jsonc`. The checked-in all-zero
   UUID is deliberately non-deployable production scaffolding; replace it
   before the first remote migration or deployment.

4. Keep the R2 bucket private. Do not enable an `r2.dev` public URL or attach a
   public custom domain. The Worker binding does not require either.

5. Apply the initial migration deliberately:

   ```sh
   pnpm exec wrangler d1 migrations apply roast-log --remote \
     --x-provision=false --x-auto-create=false
   ```

6. Run `pnpm verify`, then deploy once from the main workflow or manually:

   ```sh
   pnpm exec wrangler deploy --x-provision=false --x-auto-create=false
   ```

Workers Static Assets serves `dist/client`. Unknown navigation paths fall back
to the Vite SPA, while `run_worker_first: ["/api/*"]` always sends API requests
to the Worker.

## GitHub secrets and main-branch deployment

Add these repository or production-environment secrets in GitHub:

- `CLOUDFLARE_ACCOUNT_ID` — the production Cloudflare account ID.
- `CLOUDFLARE_API_TOKEN` — a least-privilege token scoped to that account and
  the Worker deployment, D1 migration, and R2 binding operations used here.

Do not put token values in `.env`, Wrangler configuration, workflow YAML, or
source. D1 database IDs and bucket names are resource identifiers, not secrets.

Pull requests run `pnpm verify` only. A push to `main` runs, in order:

```text
pnpm verify → remote D1 migrations → wrangler deploy
```

The migration must succeed before a new Worker/static-assets version is
deployed. Both remote commands explicitly disable Wrangler's automatic resource
provisioning.

## Address and view-only access

The Worker serves `https://roastlog.junyuchoo.com` (a custom domain in
`wrangler.jsonc`; the workers.dev address is off).

Anyone can open every page. Changing anything needs the owner signed in
through Cloudflare Access; `worker/access.ts` checks every write.

1. In Zero Trust → Access → Applications, add a self-hosted application for
   `roastlog.junyuchoo.com` with path `api/login`, and a policy that allows
   only the owner's email. Leave "Cookie path attribute" and "Binding cookie"
   off: the sign-in cookie must reach the whole site.
2. Copy the application's audience (AUD) tag into `ACCESS_AUD` in
   `wrangler.jsonc`. While it is empty, nobody can write.
3. Optionally, `wrangler secret put OWNER_EMAIL` so only that email may write
   even if the Access policy is widened.

"View only · Sign in" in the header goes to `/api/login`; after Access lets
the owner in, the Worker sends them back to `/`. The account icon signs out.
For `pnpm dev:worker`, put `ACCESS_GUARD=off` in `.dev.vars` to allow writes.

## Local Worker and D1 development

These commands operate on local Wrangler state only and do not contact the
production database or bucket:

```sh
pnpm d1:migrate:local
pnpm build
pnpm dev:worker
```

The ordinary product development loop remains `pnpm dev` and still uses Node,
SQLite, and the filesystem. Use `pnpm dev:worker` only when exercising the
production adapter locally.

`pnpm test:worker` runs the Worker inside Cloudflare's local runtime with
isolated D1 and R2 bindings. Its end-to-end test covers lot creation, plan
resolution, roast creation, events, cupping/reference selection, the next
same-lot plan, and attachment put/get. It also exercises batch rollback and
content-addressed shared-object behavior. No production credential is read.

## Migrations

D1 migrations are forward-only SQL files under `migrations/`. Create a new
numbered migration for each schema change; never edit a migration already
applied to production.

Before merging a migration:

```sh
pnpm d1:migrate:local
pnpm verify
```

`D1Database.batch()` is the Worker transaction primitive. Multi-table writes
must remain a single batch. Compare-and-set operations use the
constraint-backed `atomic_guards` sentry inside that same batch: a false
precondition fails a statement, and D1 rolls the complete sequence back. Do not
replace those batches with separate awaited writes.

Event aggregates additionally use a durable revision from
`roast_event_aggregate_revisions`. Delete-and-replace event saves compare and
increment that revision inside the same batch; stale operations are replayed
against fresh state a bounded number of times and otherwise return a conflict.
Empirical outcome writes are field-scoped so an update to one independent axis
cannot restore stale values into its siblings.

Application startup seeds authored machine/profile configuration idempotently,
as the local runtime already does. It never creates, migrates, or alters D1/R2
resources.

## Backup and export

Export D1 schema and data to a protected local file:

```sh
pnpm exec wrangler d1 export roast-log --remote \
  --output=./roast-log.sql
```

Export only schema for review:

```sh
pnpm exec wrangler d1 export roast-log --remote \
  --output=./roast-log-schema.sql --no-data
```

R2 is a separate authority for bytes. Back it up with an explicitly configured
private R2 S3 credential and a tool such as `rclone`:

```sh
rclone copy r2:roast-log-artifacts ./roast-log-artifacts-backup
```

Protect exports and R2 credentials as production data. A complete backup needs
both the D1 export and the R2 object copy from a consistent operational window.
Restore/import is an explicit operator procedure; it is not an application
runtime feature and must not be used to build local/cloud synchronization.
