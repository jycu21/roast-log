# Roast Log — API and database design

**Date:** 2026-08-05
**Status:** approved, not yet implemented
**Precedes:** implementation plan (to be written)

---

## 1. Context

The frontend scaffold is complete and green: 97 tests, boundary rules enforced,
`schema.graphql` checked in as the contract, MSW standing in for an API that
does not exist. `scaffold.md` §9 is satisfied except for the Cloudflare Pages
deploy, which has never run because the repository has no commits.

This spec covers the backend: a GraphQL API over a real database, reachable from
a phone in the roastery, with authorization enforced server-side.

### Goals

1. Log a real roast from a phone at the machine, with a curve photo.
2. Learn something transferable about building systems that scale — explicitly
   ranked **above** shipping quickly. Photos are the interim capture method, so
   there is no hard deadline.
3. Honour the constraints the scaffold already encodes: §6 derived-value
   ownership, §7 mutation payloads, §11 authentication before real data.

### Non-goals

Multi-user accounts, sharing, an Artisan importer, roast-curve *data* (as
opposed to photographs), offline write queueing, mobile app packaging. None are
forbidden; none have evidence yet.

---

## 2. Decisions

| Question | Decision | Why |
|---|---|---|
| Access device | Phone at the machine | Drives everything below: the API is on the public internet, so auth is on the critical path |
| Runtime + storage | Cloudflare Workers + D1 | Frontend already deploys to Cloudflare Pages; one platform, one dashboard, free at this volume |
| Topology | Standalone Worker routed at `/graphql` **and `/photos/*`** on the app's hostname | Same origin (no CORS, no cross-origin cookies) **and** independent deploys — a resolver fix ships in seconds without rebuilding the frontend |
| Authentication | Cloudflare Access, JWT verified in the Worker | Least auth code to write and get wrong; no password or session storage |
| Schema ownership | SDL-first, `packages/schema/schema.graphql` | Preserves the existing `codegen:check` machinery unchanged |
| Data access | Drizzle for schema + migrations; hand-written SQL for the roast connection | The connection query is the one worth reading literally and running `EXPLAIN QUERY PLAN` against |
| Photo storage | R2, presigned PUT direct from the browser | No image bytes through the Worker; teaches SigV4, bucket CORS, object lifecycle |
| Starting data | Empty schema plus a seed of real roasters and green lots | Nothing fictional to clean up later |

### Rejected alternatives

**Code-first schema (Pothos).** Makes resolver/SDL drift structurally
impossible, which matters on a team. Solo, with codegen already wired, it mostly
adds a DSL to learn — **but only once the API also generates resolver types.**
The `client` preset types frontend operations and nothing else; on its own it
would not check that a resolver takes the right arguments, returns the right
shape, or maps enums and scalars correctly. So `typescript-resolvers` is a
requirement of this choice, not an optional extra:

```ts
generates: {
  "./apps/web/src/gql/": { preset: "client" },
  "./apps/api/src/generated/resolver-types.ts": {
    plugins: ["typescript", "typescript-resolvers"],
    config: { contextType: "../context#GraphQLContext", useTypeImports: true },
  },
}
```

Resolvers are then declared `satisfies Resolvers`, and SDL drift fails the
build on both sides.

**API as a Pages Function.** One deploy and no possible version skew, but every
resolver fix would require rebuilding and redeploying the entire frontend. That
asymmetry bites every time something is wrong, which early on is often.

**Separate `api.` subdomain.** The conventional split, and easier to point a
second client at later. Costs CORS configuration, credentialed fetch, and an
Access policy per hostname — all avoidable by staying same-origin.

**Node + Postgres, or a VPS.** More conventional and more portable, but both add
infrastructure to learn and ~$5/month, against a Cloudflare account that already
exists.

---

## 3. Verified constraints

Checked against the D1 documentation **and** a live local D1 on 2026-08-05, not
assumed. Several of these changed the design.

| Behaviour | Result |
|---|---|
| `GENERATED ALWAYS AS … STORED` | Works |
| `GENERATED ALWAYS AS … VIRTUAL` | Works |
| Index on a generated column | Works, and **is used**: `SCAN roasts USING INDEX roasts_dtr` |
| Generated column staleness | None — correcting 512 g → 500 g moved weight loss 14.67% → 16.67% automatically |
| `ALTER TABLE ADD COLUMN … STORED` | **Rejected**: `cannot add a STORED column: SQLITE_ERROR` |
| `ALTER TABLE ADD COLUMN … VIRTUAL` | Works, indexes fine, index is used |
| `UPDATE … RETURNING` | Works |
| Batch number via `SELECT MAX(…)+1` inside `INSERT` | Works — no read-then-write race |
| Interactive transactions (`BEGIN`/`COMMIT`) | **Not supported.** `batch()` only |
| `batch()` semantics | Sequential, non-concurrent; any failure aborts and rolls back the whole sequence |
| FTS5 | Supported by D1 (documented; not yet exercised here) |

**Consequence — VIRTUAL, not STORED.** A STORED generated column can only exist
in the original `CREATE TABLE`; adding one later requires SQLite's twelve-step
table rebuild on live data. VIRTUAL can be added by any later migration, can be
indexed, and the index is used for `ORDER BY` — so it wins on every axis that
matters here, at the cost of recomputation only when read outside an index.

**Consequence — mutations are fixed statement sequences.** With no interactive
transactions, a mutation cannot interleave application logic between writes.
The one place this could have been a problem — allocating the next batch number
— expresses in pure SQL instead, so nothing is blocked.

Sources: [D1 generated columns](https://developers.cloudflare.com/d1/reference/generated-columns/),
[D1 Worker API](https://developers.cloudflare.com/d1/worker-api/d1-database/),
[D1 SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/)

---

## 4. Repository layout

```text
roast-log/
  apps/
    web/                       # everything currently in src/, moved wholesale
    api/
      src/
        index.ts               # Worker fetch handler, GraphQL Yoga
        auth/access.ts         # verify the Cloudflare Access JWT
        db/schema.ts           # Drizzle table definitions
        db/migrations/         # generated SQL, applied by wrangler
        loaders/               # DataLoader factories, constructed per request
        resolvers/
        sql/roasts.ts          # hand-written connection query
        photos/                # R2 presigning and streaming
      wrangler.toml
  packages/
    schema/                    # schema.graphql — the shared contract
    domain/                    # shared test fixtures (§6 drift alarm)
  docs/superpowers/specs/
```

The frontend move is mechanical churn with no behaviour change. Paths that must
be updated with it:

- `codegen.ts` — schema path becomes `packages/schema/schema.graphql`
- `.dependency-cruiser.cjs` — every `^src/` pattern becomes `^apps/web/src/`
- `tsconfig.*.json`, `vite.config.ts` — relocated
- `.github/workflows/*.yml` — workspace-aware install and per-app scripts

The 97 existing tests are the safety net; the move is done when they pass again.

---

## 5. Database schema

Five tables.

```sql
roasters      (id, name, type, active, created_at, updated_at)

green_lots    (id, name, slug UNIQUE, origin, producer, variety, altitude,
               arrival_date, process, process_slug, created_at, updated_at)

roasts        (id, batch_number INTEGER UNIQUE, roast_date, status,
               green_lot_id → green_lots, roaster_id → roasters,
               green_in_grams, roasted_out_grams,
               charge_temp_c, turning_point_seconds, turning_point_temp_c,
               dry_end_seconds, first_crack_seconds, first_crack_temp_c,
               drop_seconds, drop_temp_c,
               curve_photo_key, notes, created_at, updated_at)

cupping_scores      (roast_id PK → roasts, fragrance_aroma, flavour,
                     aftertaste, acidity, body, balance, overall, cupped_at)

roast_tasting_notes (roast_id → roasts, note)
```

### `curve_photo_key`, not `curve_photo_url`

The database stores the R2 object key. `Roast.curvePhotoUrl` is produced by the
resolver at read time. Storing a URL bakes in the bucket hostname and the
serving scheme, and changing either would mean rewriting rows.

### Derived values are generated columns

This is how §6 is satisfied. Derivation lives in exactly one place — the schema
— and the engine recomputes on every write, so a corrected charge weight cannot
leave a stale figure behind. These are projections maintained by SQLite, not a
second source of truth.

```sql
dtr_pct REAL GENERATED ALWAYS AS (
  CASE WHEN drop_seconds > 0 AND drop_seconds > first_crack_seconds
       THEN (drop_seconds - first_crack_seconds) * 100.0 / drop_seconds END
) VIRTUAL

weight_loss_pct REAL GENERATED ALWAYS AS (
  CASE WHEN green_in_grams > 0 AND roasted_out_grams > 0
        AND roasted_out_grams <= green_in_grams
       THEN (green_in_grams - roasted_out_grams) * 100.0 / green_in_grams END
) VIRTUAL

development_seconds INTEGER GENERATED ALWAYS AS (
  CASE WHEN drop_seconds > first_crack_seconds
       THEN drop_seconds - first_crack_seconds END
) VIRTUAL
```

`Roast.totalSeconds` is documented in the contract as an alias of `dropSeconds`,
so the resolver returns that column directly. A generated column for it would be
a copy of its own input.

Cupping totals follow the same pattern: `judged_total` is the sum of the seven
attributes, `total` is `judged_total + 30`.

### Indexes, matched to the filter shape

```sql
roasts(roast_date DESC, id DESC)          -- default sort
roasts(status)
roasts(green_lot_id)
roasts(roaster_id)
roasts(green_in_grams)
roasts(dtr_pct DESC, id DESC)             -- generated
roasts(weight_loss_pct DESC, id DESC)     -- generated
green_lots(slug) UNIQUE
roast_tasting_notes(roast_id)
```

### Invariants enforced by the database, not the resolver

- `UNIQUE(batch_number)` — two clients logging simultaneously cannot both create
  batch 15. One receives a constraint violation instead of the application
  performing a check-then-insert that races.
- **Ordering, whenever both values are present.** These hold at every status,
  including drafts, because they are physically impossible rather than merely
  incomplete:

```sql
CHECK (turning_point_seconds IS NULL OR dry_end_seconds IS NULL
       OR turning_point_seconds < dry_end_seconds)
CHECK (dry_end_seconds IS NULL OR first_crack_seconds IS NULL
       OR dry_end_seconds < first_crack_seconds)
CHECK (first_crack_seconds IS NULL OR drop_seconds IS NULL
       OR first_crack_seconds < drop_seconds)
CHECK (green_in_grams IS NULL OR green_in_grams > 0)
CHECK (roasted_out_grams IS NULL OR green_in_grams IS NULL
       OR (roasted_out_grams > 0 AND roasted_out_grams <= green_in_grams))
```

- **Completeness, only at `CUPPED`.** A scored roast must have the numbers its
  score is being compared against:

```sql
CHECK (status <> 'CUPPED' OR (green_in_grams IS NOT NULL
       AND roasted_out_grams IS NOT NULL AND first_crack_seconds IS NOT NULL
       AND drop_seconds IS NOT NULL))
```

  Deliberately **not** applied at `RESTING` or `READY`. The design's form offers
  "Save as resting" without demanding every field, and a constraint that rejects
  a save the UI invites is a bug in the database, not a safeguard.

- **Cupping attributes bounded** — `CHECK(fragrance_aroma BETWEEN 0 AND 10)` and
  the same for the other six, matching the 0–10 range the sheet clamps to.
- **Tasting notes are a set** — `PRIMARY KEY (roast_id, note)`. The design
  renders them as toggleable chips with no ordering, so a position column would
  encode an order nothing reads.

---

## 6. Resolver layer

### Derivation

Resolvers pass the generated columns straight through. The API is canonical per
§6; the frontend's `roast-metrics.ts` remains preview-only for unsaved form
input.

Evidence the two already agree, before either was written to match the other:
the D1 probe returned `18.309859154929576` and `14.666666666666666` for batch
01; `roast-metrics.fixtures.ts` asserts `18.30985915492958` and
`14.666666666666666`. The fixtures move to `packages/domain/` so both suites
import the same numbers and drift shows up as a failing test.

### Three queries per 25-row page

| Field | Strategy | Rationale |
|---|---|---|
| `cupping` | `LEFT JOIN` in the connection query | True 1:1 — a join cannot duplicate |
| `tastingNotes` | `json_group_array` in the same query | 1:many, aggregated inline, no second round-trip |
| `greenLot` | DataLoader | ~5 distinct lots across 25 rows; a join ships each lot row five times |
| `roaster` | DataLoader | Usually one roaster for all 25 |

**Loaders are constructed per request, never at module scope.** Workers keep the
isolate alive between requests, so a module-level loader would serve one
request's cached rows to the next.

### Cursor pagination

Keyset, not offset. Cursors are opaque base64 of `{sortValue, id}`, with `id`
always appended as a tiebreaker so the ordering is total — two roasts with an
identical DTR straddling a page boundary is exactly how rows get skipped or
repeated.

Nullable sort columns are the trap: a draft roast has no `dtr_pct`, and
`WHERE dtr_pct < ?` silently drops every NULL row. Sorting is therefore explicit:

```sql
ORDER BY (dtr_pct IS NULL), dtr_pct DESC, id DESC
```

Row-value comparison (`WHERE (sort_col, id) < (?, ?)`) is supported by SQLite
3.15+ but has not been exercised on D1 here; the fallback form
(`sort_col < ? OR (sort_col = ? AND id < ?)`) is equivalent and unconditionally
safe. Verify during implementation and use the row-value form if it works.

### Filters

Built dynamically from `RoastFilter`, always parameterised — no string
interpolation into SQL, ever.

Free-text search starts as `LIKE '%…%'`, which cannot use an index and is
entirely adequate at 500 rows. FTS5 is deliberately deferred to the scalability
exercise in §10, so the problem is felt before the fix is applied.

---

## 7. Mutations and §7 consistency

Two findings make this simpler than the scaffold anticipated:

- **`Roaster.lastUsedAt` needs no write.** It is `MAX(roast_date)` over that
  roaster's roasts — a resolver field. Still authoritative, and now unable to
  drift because nothing stores it.
- **Work items are not a table.** They are derived from roast status, so
  `removedWorkItemId` and `createdWorkItem` are computed from the before-and-
  after status rather than looked up.

**Green-lot stock is out of scope.** An earlier draft had `logRoast` decrement
`remaining_grams`, which dragged in a stock field the design deliberately omits
("weights and stock come later — this is the reference record"). Dropped until
there is a reason for it. It also removes the only mutation needing two writes,
so `logRoast` is now a single statement.

`logRoast`:

```sql
-- batch number and insert in one statement — no read-then-write race
INSERT INTO roasts (id, batch_number, …)
VALUES (?, (SELECT COALESCE(MAX(batch_number), 0) + 1 FROM roasts), …)
RETURNING *;
```

`batch_number` is an integer; `01` is formatting applied in the resolver, not a
stored string cast on every read and sort.

Numbers are never reused, because **roasts are never hard-deleted** — there is
no `deleteRoast` mutation and this spec does not add one. If one is ever added
it must not renumber, and allocation must move to a monotonic sequence
independent of the rows.

A failure rolls back and the mutation returns an error — the path the
frontend's optimistic-rollback test already exercises.

`updateRoast` additionally reads the prior status as statement 1 of the same
batch, so the reported work-item delta is computed from a consistent snapshot.

---

## 8. Authentication

Access attaches a signed JWT to every request. The Worker verifies it:

```ts
const JWKS = createRemoteJWKSet(
  new URL(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`),
);

const { payload } = await jwtVerify(token, JWKS, {
  issuer: `https://${env.ACCESS_TEAM_DOMAIN}`,
  audience: env.ACCESS_AUD,      // this application, not any app on the account
});
if (payload.email !== env.OWNER_EMAIL) throw new GraphQLError("Not authorised");
```

**Take the token from the `Cf-Access-Jwt-Assertion` header, not the cookie.**
Access reads its own `CF_Authorization` cookie and attaches the assertion header
to the authenticated request; Cloudflare documents the header as the value an
origin should validate, and the cookie is not guaranteed to reach it. The
browser still needs no Apollo configuration — the cookie is what starts the
flow, it is simply not what the Worker reads.

```ts
const token = request.headers.get("cf-access-jwt-assertion");
if (!token) throw new GraphQLError("Not authenticated");
```

**Both paths must be routed to the Worker.** A single `/graphql` route would
send `/photos/...` to the Pages application instead, where it does not exist.

```toml
workers_dev = false

[[routes]]
pattern = "roast.example.com/graphql*"   # the wildcard matters for GET + query string
zone_name = "example.com"

[[routes]]
pattern = "roast.example.com/photos/*"
zone_name = "example.com"
```

The Worker rejects anything else itself rather than relying on routing alone.

**`workers_dev = false` in `wrangler.toml`.** By default the Worker is also
reachable at `roast-log-api.<subdomain>.workers.dev`, which Access does not sit
in front of. Leaving it enabled makes every resolver publicly reachable
regardless of the Access policy. This is the single most consequential line in
the deployment configuration.

Verifying `aud` matters for the same class of reason: without it, a token minted
for any other Access application on the account is accepted.

JWKS is fetched once and cached in the isolate. Local development short-circuits
to a fixed identity via a `DEV_IDENTITY` variable. **Production fails closed** —
if `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` is unset the Worker throws at startup,
mirroring the frontend's `env.ts`. A missing auth configuration must never
degrade into an open API.

Same-origin means the browser sends its Access cookie to `/graphql` without any
credentials configuration, so the Apollo link needs no changes. The Worker still
verifies the assertion header, not that cookie.

---

## 9. Photos

```text
requestPhotoUpload(contentType, bytes) → { uploadUrl, key }   presigned PUT, 5 min
phone PUTs bytes ────────────────────────────────────────────→ R2, direct
logRoast(curvePhotoKey: key)           → key stored in D1
```

The signature pins `Content-Type` and size, which constrains the *request* — it
does not prove the bytes are an image. A presigned URL is replayable until it
expires and a matching header is trivially supplied. So the key is validated
**after** the upload, before it is ever stored against a roast:

```ts
const object = await env.PHOTOS.head(key);
if (!object) throw new GraphQLError("Uploaded photo not found");
if (object.size > MAX_BYTES) throw new GraphQLError("Photo too large");
if (!ALLOWED.has(object.httpMetadata?.contentType ?? ""))
  throw new GraphQLError("Unsupported photo type");
```

Content-type metadata is still only metadata; a magic-byte check on the first
bytes is what actually establishes the format, and belongs here too. Accepted
types: `image/jpeg`, `image/png`, `image/heic`. Cap: 15 MB.

**This changes the contract.** `LogRoastInput.curvePhotoUrl` and
`UpdateRoastInput.curvePhotoUrl` become `curvePhotoKey`, because the client now
submits an R2 object key rather than a URL it invented. The *output* field
`Roast.curvePhotoUrl` is unchanged — the resolver still produces a URL. Existing
frontend code is barely affected: `quick-entry.tsx` never sent the field, and
`RoastDetailFragment` selects the output field only. `requestPhotoUpload` is a
new mutation, so `packages/schema/schema.graphql` gains it in the same change.

**Reads take the opposite approach, deliberately.** `Roast.curvePhotoUrl` points
at `/photos/:key` on the same origin and the Worker streams `r2Object.body`
into the `Response`. The upload concern is *buffering* a multipart body in Worker
memory; a download is a zero-copy stream. In exchange there is no signed-URL
expiry to manage and photos sit behind the same Access boundary as everything
else.

**No move, and therefore no pretend atomicity.** An earlier draft had uploads
land under `pending/` and the mutation move them to `roasts/`. That was wrong:
R2 has no rename — prefixes are just part of the key — so a move is copy plus
delete across two services that share no transaction with D1. It opens three
failure windows: D1 succeeds and the copy fails, leaving a roast pointing at
nothing; the copy succeeds and D1 fails, leaving an orphan under the final
prefix; the copy succeeds and the delete fails, leaving duplicates.

Instead the permanent key is minted up front — `photos/{uuid}.{ext}` — the
browser uploads straight to it, and `logRoast` verifies the object exists and
stores that same key. Abandoned uploads leave cheap orphans, which is an
accepted cost at this volume.

When orphan accumulation becomes measurable, add a `photo_uploads` table
(`object_key`, `content_type`, `expected_bytes`, `status`, `created_at`,
`attached_roast_id`) and sweep old `PENDING` rows. Not before — that table is
bookkeeping for a problem that does not exist yet.

Phone photo rotation is handled by the browser's default
`image-orientation: from-image`; no server-side EXIF work.

---

## 10. Testing

1. **Shared fixtures** — `packages/domain/roast-metrics.fixtures.ts`, imported by
   both suites, so SQL and TypeScript cannot drift apart quietly.
2. **Real D1 integration tests** via `@cloudflare/vitest-pool-workers` — actual
   SQL against a real database, not a mock.
3. **Auth tests** — unsigned, wrong-`aud`, expired and absent tokens each
   rejected.
4. **Query-count assertions** — a counting proxy over the D1 binding; a 25-row
   page costs 3 queries, and a regression to 51 fails CI.
5. **Query-plan assertions** — `EXPLAIN QUERY PLAN` asserting `USING INDEX`;
   dropping an index turns the build red.
6. **Pagination invariants** — insert a roast mid-pagination, assert no row is
   skipped or repeated.
7. **Contract tests** — validate every frontend GraphQL document against the
   checked-in SDL (codegen does most of this statically), then execute
   representative generated documents against the real Worker. The frontend's
   tests all rest on the mock and the API agreeing.

### Scalability curriculum

Sequenced so each step has a prediction that can be checked:

```text
1. generate 50k roasts / 200 lots
2. measure p50/p95 on the connection query, filtered and unfiltered
3. watch LIKE '%…%' crawl → add FTS5 → measure again
4. delete an index → read the plan → watch test 5 fail
5. toggle DataLoader off → watch test 4 fail, and the latency
6. VIRTUAL vs STORED at 50k rows — does the index make them equivalent?
```

Step 6 needs a second table built with STORED columns from the start, since
STORED cannot be added by `ALTER TABLE` (§3). Build it in the synthetic
database, not the real one.

---

## 11. Sequencing

```text
1. move src/ → apps/web/, confirm all 97 tests pass       pure churn, no behaviour change
2. apps/api skeleton, D1 binding, first migration
3. Access + JWT verification, workers_dev = false          before any real data exists
4. read resolvers, DataLoader, cursors
5. mutations, batch(), constraints
6. R2 upload and streaming reads
7. seed real roasters and lots, log batch 01
8. scalability curriculum (§10)
```

Auth lands before data deliberately. `scaffold.md` §11 requires that nothing
point at real roast records until authorization is enforced server-side; the
cheapest way to honour that is for the records not to exist yet.

**The implementation plan covers steps 1–7.** Step 8 is a separate exercise
against a working system and gets its own plan — folding it in would mean
optimising against synthetic load before a single real roast has been logged.

Throughout this document, a bare `§N` refers to a section of this spec;
references to the frontend scaffold are written `scaffold.md §N`.

---

## 12. Known snags and open items

**`env.ts` rejects a relative GraphQL URL.** It validates with
`z.url({ protocol: /^https?$/ })`, but same-origin wants `VITE_GRAPHQL_URL` to be
`/graphql`, a path. The app will fail to boot. Small fix — accept either a URL or
a root-relative path — but it must be in the plan explicitly, because it
surfaces at the deploy step where it is expensive to diagnose.

**A custom domain is a prerequisite for this topology.** Access can protect
Pages preview deployments, so a blanket "Access cannot touch `*.pages.dev`" is
too strong — but a Pages app, a path-routed Worker and one Access application on
a single hostname does require one. If the frontend is on `pages.dev`, acquiring
a domain (~$10) is step 0 and blocks milestone 3 in §11.

**Real roasters and green lots are needed for the seed** — machine names and
types, and lot reference records (name, origin, producer, variety, altitude,
arrival date, process). No stock figures; see §7.

**Row-value comparison on D1 is unverified.** See §6; the fallback is safe.

**FTS5 on D1 is documented but unexercised here.** It is deferred to §10 step 3
and is not on the critical path.

---

## 13. What D1 will and will not teach

The stated goal ranks transferable learning above shipping speed, while the
platform was chosen partly for convenience and cost. Both can be true, but the
limits belong in writing rather than being discovered later.

This project exercises serverless request handling, single-writer database
constraints, SQL query planning, keyset pagination, edge authentication, object
storage, cross-service consistency without distributed transactions, migration
under real constraints, and failure handling.

It does **not** exercise interactive transactions, isolation levels, row
locking, connection pooling, read-replica routing, or long-lived background
workers. §3 already ran into the first of those.

Reconsider D1 when any of these becomes true:

```text
- a mutation genuinely needs application logic between transactional statements
- write contention is measurable
- more than one person needs isolation from another's writes
- background processing becomes operationally important
- reporting queries start interfering with interactive writes
```

Until then the limitation is part of the architecture story, not a defect in it.

---

## 14. Explicitly out of scope

Per `scaffold.md` §10, and not to be added without evidence: SSR, a second
datastore, queues, subscriptions, multi-tenancy, an ORM abstraction layer over
Drizzle, Docker, Terraform, or a staging environment beyond Cloudflare's own
preview deployments.
