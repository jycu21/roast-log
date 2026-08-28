# Roast Log — system context

A single-file briefing on what this system is, how it is built, and what state
it is in. Written to stand alone: paste it into a fresh conversation that has no
access to the repository.

**As of:** 2026-08-28 · branch `roasting-evidence` · 1016 tests passing, lint /
`depcruise` / `tsc -b` / `codegen:check` / `build` all clean.

---

## 1. What it is

A coffee-roasting logbook for one person and one machine (a Kaleido M10). The
job it does: **turn a photo of a roast curve into a decision about the next
roast.** Everything else is bookkeeping in service of that.

The loop:

```
green lot → plan the roast → roast + photo → fill in details → rest → cup
          → one change → next roast
```

The system never predicts flavour. It compares what was planned against what
happened and applies a named rule to suggest exactly one change.

Four surfaces, which are also the four tabs:

| Tab | What it holds |
|---|---|
| **Todo** | What needs attention, grouped by action, plus two "the filing looks wrong" panels |
| **Roast log** | The table of batches, with token filters, sort, and a live detail pane |
| **Green lots** | The coffees — origin, measured properties, and per-lot score stats |
| **Roasters** | The machines |

Roast curves are captured as **photographs**, not as data. That is deliberate
and interim, and it is why there is no hard deadline on the backend.

---

## 2. Vocabulary

These words changed during the design's life. Earlier drafts — and an
out-of-date context document in the design project — use different ones. **The
design markup is authoritative; the terms below are current.**

| Current | Means | Superseded |
|---|---|---|
| **Charge bias** | The first-roast charge decision: gentler / standard / stronger | "heat tolerance" High/Medium/Low; "bean hardness"; "family A/B/C" |
| **Early-energy bias** | The first-roast energy decision, decided separately | — |
| **Machine batch profile** | One machine's configuration at one batch size. Owns every number | "batch line" |
| **Phase targets** | The planned range for each roast phase | "corridors" |
| **Reference roast** | A past roast used as a starting profile | "anchor" |
| **Execution** | Roast OK or Roast stalled — did the machine do its job | "mechanical", "faulted" |
| **Cupping verdict** | not tasted yet / worth repeating / not worth repeating | "sensory-validated" |
| **Outcome** | The structured result of a cupping | — |
| **Advisor** | The one-change suggestion card | — |

**The roaster classifies nothing.** The two biases are *decisions the app
makes*, not properties a coffee has, and there is no High/Medium/Low field to
fill in. `generic-v1` reads measured density for charge and measured moisture
for early energy — one input each, decided independently — and each bias is
resolved into a temperature by the selected **machine batch profile**, never by
a global table. A manual override stays available and is labelled *adjusted*.

The single tolerance field could not describe a coffee wanting a gentle charge
but strong early energy, which is a real combination it silently flattened.

---

## 3. Stack and runtime

There IS a backend, and it runs locally:

```
browser → typed REST client (/api) → local Node HTTP service
        → SQLite (one file) + filesystem artifact store
```

- **React 19** + **TypeScript 6** + **Vite 8**
- **TanStack Router** — file-based routes, validated search params
- **Zod 4** wire contracts in `src/shared/api/contracts.ts`, validated on BOTH
  sides — the client parses every response against the schema the handler
  parsed the request with
- **node:sqlite** (`DatabaseSync`) — no ORM, hand-written SQL, one file
- **Apollo Client 4** + **GraphQL** v16 — only for the surfaces not yet
  migrated: roasters and the Todo board
- **graphql-codegen** client preset → `src/gql/` (generated, committed, never edited)
- **Tailwind v4**, closed token set in `src/index.css`
- **react-hook-form**; **Vitest** + Testing Library + **MSW**;
  **dependency-cruiser**; **oxlint**

`pnpm dev` starts the API (:8787) and the client (:5173, `/api` proxied). Data
lives in `~/.roast-log/` — `roast-log.sqlite` and `artifacts/` — overridable
with `ROAST_LOG_DATA_DIR`. `GET /api/health` names the database it is serving.
See the README for backup and the two mock modes.

**MSW is test and mock infrastructure only.** In development it registers the
GraphQL handler alone, so it can never answer `/api`, and there is no
REST→GraphQL fallback anywhere: a failing API looks like a failing API.

`pnpm verify` = lint → deps:check → typecheck → test → codegen:check → build.
The script is `verify`, not `ci` — `ci` collides with pnpm's own builtin.

---

## 4. Architecture

Feature-sliced, boundaries mechanically enforced:

```
src/
  routes/      TanStack file routes — four tabs + modal routes
  features/    roasts · cupping · green-lots · roasters · worklist
  entities/    roast (status, score, cup-goal, outcome, execution, events,
               empirical outcome, comparison) · green-lot · measurement
  shared/      api/ (contracts + typed client) apollo/ config/ errors/ filters/
               nav/ ui/ lib/
  gql/         GENERATED — committed, never hand-edited
  test/        MSW handlers, in-memory db, seed, render helpers
api/
  app.ts       THE COMPOSITION ROOT — one database, one artifact store, one graph
  server.ts    Node HTTP server · main.ts entry · http/ the Request adapter
  core/        roasts: list, detail, creation, edits, inventory side effects
  roast-events/ what happened, and when
  empirical/   outcomes, experiments, comparisons, artifacts, deferred work
  lots/        green lots — the authority the planner reads
  catalogue/   machines, batch profiles, plan resolution, calibration
```

**Import rules** (CI fails on violation): `routes/` → features, entities,
shared · `features/` → entities, shared, **never another feature** ·
`entities/` → shared only (plus a documented entity→entity exception for
`measurement/`) · `shared/` → nothing above · only `features/*/graphql/` may
touch `src/gql/`.

### Load-bearing decisions

**1. The API owns derivation.** Raw measurements are stored; `weightLossPct`,
`developmentSeconds`, `dtrPct`, `deltaBtC` and a plan's `firstCrackProjected`
are resolver fields. The client never recomputes a *saved* roast. The one
exception is live preview of unsaved form input, which is why the comparison
strip runs against the edit form's draft rather than the saved record.

**2. Commands return authoritative effects.** Logging a roast changes several
facts at once, so the REST response includes the saved roast and the affected
lot, machine and work-item values. The client never treats an optimistic guess
as the stored result.

**3. Filter and sort state lives in validated URL search params.** The schema
sits on the parent `/roasts` route, not the index — children inherit search
params, so filters survive a detail modal opening over the table.

**4. Modals are routes** (`/roasts/$roastId/edit`, `…/cupping`) rendered over
the table via `<Outlet/>`. Exceptions: quick entry is a local-state overlay, and
the run sheet is local state over whatever opened it.

**5. Mobile is responsive, not a second tree.** The design draws two frames
because it is a canvas; the app changes layout at `lg`.

**6. One authority per fact, and the transport says which.** Everything the
roast loop needs — roasts, events, plans, outcomes, experiments, comparisons,
artifacts, deferred work, machines, batch profiles, **green lots** and
**tastings** — is REST over SQLite. GraphQL is what has not been migrated yet, not a second opinion:
no fact is served by both.

Green lots were the last mixed-authority case and are now REST-only. It mattered
because `densityGramsPerLitre` and `moisturePct` are planning inputs: while the
lots screen wrote one store and `resolvePlan` read another, an operator could be
shown 842 g/L and get a plan that had never heard of it. `GET /api/lots`,
`GET /api/lots/:id`, `POST /api/lots` and `PATCH /api/lots/:id` read and write
the same `green_lots` table the planner reads, and the GraphQL `GreenLot` type
no longer carries a measurement at all.

---

## 5. Data model

`src/shared/api/contracts.ts` is the REST contract for the durable loop.
`schema.graphql` is the remaining GraphQL mock contract; it is hand-authored and
codegen reads it for the roasters and current-work/attention views.

**GreenLot** — REST, not GraphQL. `src/shared/api/contracts.ts` holds the
contract and `green_lots` holds the row: identity and provenance (name, slug,
origin, producer, variety, altitude, arrival date, process), the measured
properties `densityGramsPerLitre` and `moisturePct`, and `remainingGrams`.
Stats are derived on read from the lot's roasts.

**Null means unmeasured.** Nothing infers a density from an origin or a process,
and nothing substitutes a mid band for a reading nobody took. Inventory is
derived from roasts: the lot sheet does not show stock and does not send it, and
an omitted field is left alone while an explicit null clears a reading.

**Roast** — raw temperatures and weights plus canonical `RoastEvent` milestones.
First-crack and drop times are projections of those events, not competing roast
columns. Derived fields include `weightLossPct`, `developmentSeconds`,
`totalSeconds`, `dtrPct` and `deltaBtC`. Status moves through the normal roast
states or `ABORTED`; the record also carries the accepted plan, execution,
cupping verdict and reference state.

**ΔBT is a plain difference** — `dropTempC − firstCrackTempC`, in °C. Not a
per-minute rate. (The design project's context doc says otherwise; it is wrong.)

**RoastPlan** — optional, captured before roasting. Its numbers come from the
selected **machine batch profile**: the green rule chooses two biases, the
profile resolves them into a charge target and a control sequence, and the
**cup goal contributes offsets** to the Maillard, development and ΔBT *target
windows* — never to a control step. Every range is then editable.
`firstCrackProjected` is derived as drying + Maillard and never stored. A plan
is a *snapshot*: it carries its profile revision and heuristic version, so
calibrating the profile or changing the rule later does not rewrite it. May
name a `referenceRoast`.

| Tolerance | Charge | Drying |   | Cup goal | Maillard | Development | ΔBT |
|---|---|---|---|---|---|---|---|
| High | 212–214 | 5:00–5:20 |   | Clarity | 2:45–3:05 | 1:05–1:15 | 4–5 |
| Medium | 210–212 | 5:15–5:35 |   | Fruity black | 3:00–3:15 | 1:10–1:25 | 5–6 |
| Low | 208–210 | 5:30–5:50 |   | Omni | 3:05–3:25 | 1:15–1:30 | 6–7 |
|  |  |  |   | Body black | 3:15–3:30 | 1:15–1:30 | 6–7 |
|  |  |  |   | Milk | 3:20–3:40 | 1:25–1:35 | 7–8 |

**CuppingScore** — SCA 100-point: seven judged attributes in 0.25 steps plus a
fixed 30. Carries a **primary outcome** (required on input, nullable on read —
batches cupped before outcomes existed have none), an optional secondary, and
`versusPrevious`.

**Outcomes** (eleven, alphabetical): Ashy · Baked · Bitter finish · Flat ·
Grassy · Harsh acidity · Muted sweetness · Roasty · Sweet & clear · Thin body ·
Underdeveloped.

**Execution and verdict are independent axes.** Execution is `CLEAN` or
`STALLED` and is **set by hand, never derived** from the drying miss — a roast
can leave its window for reasons that are not mechanical. They read as one line:
"Roast OK · not tasted yet".

**Writes:** everything goes over REST — `POST /api/roasts`,
`PATCH /api/roasts/:id`, the event routes, the empirical routes,
`POST /api/roasts/:id/cupping`, `POST /api/lots`, `PATCH /api/lots/:id`,
`POST /api/profiles/:id/calibrations`. Roaster CRUD is what is left on GraphQL.

**A tasting is one write.** `POST /api/roasts/:id/cupping` records the score and
its outcomes on the roast, what the cup tasted of in the durable sensory record,
and — only when the operator ticked them — that the roast is worth repeating and
is THE reference for its coffee. Those last two are what `resolvePlan` reads, so
nothing derives them: a flavour word does not approve a roast, an approved roast
does not become the reference, and a high score does neither. A lot has one
reference, and promoting a roast clears the previous holder in the same
transaction.

---

## 6. The derived surfaces

**Comparison strip** — a ledger row on roast details under the derived metrics,
2px rule above. Four cells: **Drying Δ** (against the *midpoint* of the target;
±30 s is the threshold), **First crack** (inside or outside the projected
window), **ΔBT** (against the goal's range), **Weight loss**. Brass when good,
flag red when out. **Weight loss is never flagged** — it is a cross-check, an
outcome of the whole roast rather than a target anyone set. A roast with no plan
still gets a strip, run against the lot's defaults, and the hint says
"· lot default" rather than "· planned".

**Advisor** — appears once a cupping has recorded an outcome. A lookup table
keyed on the primary outcome, eleven rules `R-00`–`R-11`, and every card's
footer reads "Rules-based, not a prediction". A **stalled** roast gets the
mechanical variant instead (`R-M1`, "fix the mechanics"): if the machine failed,
the cup cannot judge the profile. **Accepting is load-bearing** — it is what
makes the next roast of that lot ask Better / Same / Worse.

**Run sheet** — the plan turned into seventeen stages from preheat to drop, each
with a condition to wait for, an ETA and the M10's heat / air / drum settings.
The cue is the point: *change controls when the condition arrives, not when the
clock does.* With a reference roast the windows collapse to that roast's
actuals.

**Attention band** — two panels under the Today board: **Cup this reference
roast** (references not yet cupped) and **This lot disagrees with its
neighbours** (lots whose drying leaves its window — a better question than
re-checking a classification nobody should have been asked for). Both are the server's judgement; a filtered roast list
cannot count them.

---

## 7. Design system

Swiss / Müller-Brockmann: strict grid, 1px hairlines and 2px section rules, no
rounded corners, no gradients, no icons beyond a circled (i).

| Role | Value |
|---|---|
| Paper | `#F2F1EE` |
| Ink | `#111110` |
| Brass — accent, "good", keep | `#9C7C33` |
| Signal — score panels, active cupping | `#FFE01B` |
| Flag — out of range | `#E8140C` |
| Muted `#6E6C64` · hairline `#DDDAD1` · surface `#E9E7E0` |

Helvetica Neue for UI, **IBM Plex Mono for every number** — times, temps,
weights, scores, deltas, rule ids. Labels are 9–11px uppercase at 0.18–0.22em.
The palette and type scale are **closed sets**: Tailwind's defaults are cleared
(`--color-*: initial`, `--text-*: initial`) so a stray `text-base` fails loudly.
Type steps are px-named (`text-13`) to map 1:1 to the design source, which makes
porting verifiable by grep.

Tooltips are **click-to-open panels, one at a time** (`shared/ui/tip.tsx`),
never native `title` attributes.

The design source is `docs/design/roast-log.dc.html` (2,799 lines), refreshed
from the remote canvas on 2026-08-21. It is **read-only material to be ported,
not redesigned.** Audit against the markup, not screenshots.

---

## 8. Current state

The design port is complete, the roast loop is durable, and the local service is
what the client talks to.

**Real and durable (REST + SQLite):** roasts, captured events, accepted plans,
empirical outcomes, experiments, controlled comparisons, artifact bytes,
deferred work, machines, batch profiles, calibrations, green lots, and tastings
— including the approval and reference state same-lot planning reads.

**Still mocked, and therefore not durable:** roasters, and the Todo board's
current-work and attention views. Durable deferred work and recently cupped
roasts on that page already come from REST. The browser console says so on every
load, and the README's table spells out which is which.

**Next, in order:** roasters, then the Todo board.

Deployment is unchanged and out of scope: this runs on the machine beside the
roaster. The 2026-08-05 Cloudflare/D1 API spec in
`docs/superpowers/specs/` predates all of this and is not what was built.

---

## 9. Conventions

- Sortable columns cycle default → ascending → descending → default.
- Tasting notes, processes and outcomes are alphabetical.
- Modals size to content with pinned action bars; below `sm` they are full pages.
- A cupping cannot be saved without a primary outcome.
- Planning is optional — **Skip is a first-class action**, equal to Save.

---

## 10. Gotchas that have cost time

- **Tailwind v4 scans source text.** `lg:${COLUMNS}` produces a class the
  compiler never sees. Write variants out in full.
- **Ranges are stored as text, parsed once at save.** A controlled input backed
  by parsed bounds reformats itself between keystrokes — typing "3" into a
  Maillard box turns it into "3–3" before the second character lands.
- **Both responsive layouts render in jsdom**, since the breakpoint is CSS.
  Unscoped queries match twice; the alternates carry `data-layout`.
- **Apollo's store field name is `roasts:{}`**, not `roasts({})`.
- **The codegen preset strips `__typename`** from result types, but Apollo needs
  it at runtime to normalise an optimistic write. Hence one documented cast.
- **Mutation promises must go through `onSaved()`** — Apollo rejects `mutate()`
  on a GraphQL error and an unhandled rejection crashes the test run.
- **`env.ts` rejects a relative GraphQL URL**, but same-origin deployment wants
  `/graphql`. The app will fail to boot; small fix, expensive to diagnose at the
  deploy step.
- **`src/gql/` and `src/routeTree.gen.ts` are generated but committed** — CI
  typechecks before it builds and `tsc` cannot produce either.
- **Re-run `npx msw init public/` after upgrading msw.**
- **`main.tsx` awaits the MSW worker before rendering.** Headless Chrome under
  `--virtual-time-budget` never activates it, so the page screenshots blank.
  This is a harness limitation, not a bug in the app.

---

## 11. Reading order, with the repo

1. `README.md` — how to run it, where the data lives, how to back it up.
2. `scaffold.md` — the authoritative frontend spec. `§N` references across the
   codebase point here.
3. `docs/design/roast-log.dc.html` — the design. Read-only.
4. `src/shared/api/contracts.ts` — the REST contract, and the one that matters.
   `schema.graphql` is what GraphQL still serves: roasters and the board's
   current-work/attention views.
5. `api/app.ts` — the composition root, and the shortest description of what
   the running system is.
6. `docs/HANDOFF.md` — session-to-session state and the decision log.
