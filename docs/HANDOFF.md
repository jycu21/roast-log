# Handoff — where the Roast Log work stands

**Last session ended:** 2026-08-22
**Baseline commit:** `8628402` on `design-port-24-28`
**State:** 215 tests passing; lint, `depcruise`, `tsc -b`, `codegen:check` and
`pnpm build` all clean.

**The design port is finished.** Tasks 24–28 are all done, and so is the much
larger domain rewrite that arrived with the design when it was re-fetched on
2026-08-21. The next piece of work is the backend.

---

## 1. Read these first, in this order

| File | What it is |
|---|---|
| `docs/SYSTEM.md` | Self-contained briefing on the product and the model. Start here; it is written to be pasted into a chat with no repo access. |
| `scaffold.md` | The authoritative frontend spec. Written as instructions to the agent. `§N` references throughout the codebase point here. |
| `docs/design/roast-log.dc.html` | **The design. Read-only source material to be ported, not redesigned.** 2,799 lines, refreshed from the remote canvas 2026-08-21. |
| `schema.graphql` | The GraphQL contract. Authored locally; codegen reads it. |
| `docs/superpowers/specs/2026-08-05-roast-log-api-design.md` | The API design. Approved, reviewed, **now partly out of date** — see §5. |

The design is also live at
`https://claude.ai/design/p/3340f162-5e77-4fac-ba05-0b09e76ad014?file=Roast+Log.dc.html`
via the `claude_design` MCP (`DesignSync`, `get_file`). Re-fetch and diff before
assuming the checked-in copy is current — it was 1,011 lines out of date the
last time anyone looked.

---

## 2. The standing instruction

> "port all design choices, then only fit architectural decisions in, DO NOT
> change the original design"

and later, emphatically:

> "please follow EXACTLY the design"

**Do not redesign.** Where the design and `scaffold.md` conflict, raise it
rather than resolving it silently.

**Audit against the markup, not against screenshots, and not against prose.**
This is not a style preference; it has been load-bearing twice over.

---

## 3. The design project's context document is unreliable

`Roast Log - system context.md` in the design project reads like documentation
and is **wrong in at least six places**. Every one was caught by checking the
markup, and every one would have produced working code that modelled the wrong
thing:

> **Two rows below are SUPERSEDED.** This table records a correction made
> against an older design document, and heat tolerance has since been retired
> in favour of two separately-decided biases — see `SYSTEM.md` §2 and
> `docs/first-roast-selection.md` §3. The rows are left as written rather than
> edited, because rewriting a past correction to agree with the present
> destroys the only record of why the term was there.

| It says | The markup says |
|---|---|
| "Bean hardness": Hard / Standard / Soft | **Heat tolerance**: High / Medium / Low — *superseded: both are gone; the app decides two biases and asks the roaster to classify nothing* |
| One table maps hardness → all five phase targets | Tolerance sets **charge + drying only**; the **cup goal** sets Maillard, development, ΔBT |
| Drying targets 4:20–4:40 etc. | 5:00–5:20 / 5:15–5:35 / 5:30–5:50 |
| ΔBT = (drop − FC) ÷ development minutes | ΔBT = **drop temp − FC temp**, a plain difference |
| Execution derived from the drying miss (>±30 s = Faulted) | **"You set this by hand"**, and the term is *Stalled* |
| Panel is "Re-check bean hardness" | "Re-check **heat tolerance**" — *superseded: the panel now asks whether this lot disagrees with its neighbours* |
| Batches 10 and 04 are references not yet cupped | 01, 08, 10 approved; **only 04** uncupped |
| Reference status "Clean roast · not yet cupped" | "**Roast OK · not tasted yet**" |

`docs/SYSTEM.md` in this repo replaces it and is current.

---

## 4. Decisions already made — do not re-open

| # | Decision | Why |
|---|---|---|
| 1 | **Filters are multi-select**, though the design uses radio | User overrode the design explicitly on functional grounds |
| 2 | **Quick entry is a local-state overlay**, not a route | Follows the design |
| 3 | **`/roasters/$roasterId` deleted** | The design has no per-machine page |
| 4 | **Lot form has no stock field**; `logRoast` does not decrement stock | Deferred until needed |
| 5 | Roast log is the design's **two-pane layout**, split beginning at the table header row | Restored after being wrongly ported as a centred modal |
| 6 | Pane is **resizable** (360–760px, default 460, persisted) and sticky | User request, beyond the design |
| 7 | Row links use `resetScroll={false}` | Selecting a row must not jump to the top |
| 8 | **`avgLabel` not added** | Dead code in the canvas; rendering it would invent UI |
| 9 | Empty quick entry files under **"Untitled lot"** | Ported as drawn |
| 10 | **Mobile is responsive, not a second route tree** | The design draws two frames because it is a canvas; the app changes layout at `lg` |
| 11 | The mobile board renders the **server's `WorkItem.note`**, not the canvas's hardcoded per-status strings | The schema exists so the server decides what needs attention *and why*; hardcoding would have the same item explain itself differently on two screens |
| 12 | The **attention band is its own type**, not more `WorkItemKind` values | One panel is keyed on a lot, not a roast; folding it in would force `WorkItem.roast` nullable for every consumer |
| 13 | `CuppingScore.primaryOutcome` is **nullable on read, required on input** | A cupping cannot be saved without one, but 9 of 14 seeded batches predate outcomes |

### Deliberate deviations from `scaffold.md` (all commented in place)

- `.dependency-cruiser.cjs` allows **entity → entity**: §2 puts `measurement/`
  inside `entities/` as shared vocabulary, which makes the literal reading
  unusable. entity → feature and entity → route stay forbidden.
- `features/worklist/` exists although §2's feature list omits it.
- `shared/nav/quick-entry-intent.ts` is a context above the router, because one
  button appears in two features and the thing it opens is state, not a route.

---

## 5. Outstanding work: the backend

`docs/superpowers/specs/2026-08-05-roast-log-api-design.md` is approved and has
been through one external review round. Cloudflare Workers + D1, GraphQL Yoga,
Drizzle for schema and migrations with hand-written SQL for the roast connection
query, Cloudflare Access for auth, R2 presigned PUTs for photos.

Sequencing: move `src/` → `apps/web/` (pure churn, tests are the safety net) →
API skeleton and first migration → **Access and JWT verification, before any
real data exists** → read resolvers → mutations → R2 → seed.

**The spec predates the domain rewrite.** It knows nothing about plans,
outcomes, the advisor, machine batch profiles, the two first-roast biases or
ΔBT. Before implementing:

- Its §5 table design and §6 resolver list need revisiting against the current
  `schema.graphql`, which has grown by roughly a third.
- `Query.nextBatch` and `Query.attention` are frontend-added and are not in its
  resolver list.
- The derived-column work (§5, generated columns) now has more to cover:
  `deltaBtC` is a new derived field, and a plan's `firstCrackProjected` is
  derived from two stored ranges.

Still open in that spec:

- A **custom domain on Cloudflare** is a prerequisite for the Access topology.
  Unanswered whether one exists (~$10, blocks a milestone).
- **Real roasters and green lots** are needed for the seed — including density,
  moisture and a heat-tolerance call per lot.
- Row-value comparison (`WHERE (a, b) < (?, ?)`) is unverified on D1; the
  fallback is documented and safe.
- FTS5 is documented but unexercised, deliberately deferred.
- **`env.ts` rejects a relative GraphQL URL** — it validates
  `z.url({ protocol: /^https?$/ })`, but same-origin wants `/graphql`. The app
  will fail to boot. Small fix, but it must be in the plan explicitly because it
  surfaces at the deploy step.

---

## 6. Gotchas that cost time — do not rediscover these

**Tailwind v4 scans source text.** `lg:${COLUMNS}` produces a class the compiler
never sees, so the style silently never applies. Write variants out in full.

**Ranges are stored as raw text and parsed once at save.** A controlled input
backed by parsed bounds reformats itself between keystrokes — typing "3" into a
Maillard box makes it "3–3" before the second character lands. See the note in
`entities/measurement/range.ts`, which was written before the mistake and did
not prevent it.

**Both responsive layouts render in jsdom.** The breakpoint is CSS, which jsdom
does not apply, so an unscoped query finds every item twice. The alternates
carry `data-layout` and the affected tests select a tree.

**Apollo's store field name is `roasts:{}`**, not `roasts({})`.

**The codegen client preset strips `__typename`** from result types, but Apollo
needs it at runtime to normalise an optimistic write. Hence the single
documented `as LogRoastData` cast in `quick-entry.tsx`.

**Mutation promises must go through `onSaved()`.** Apollo rejects `mutate()` on
a GraphQL error; an unhandled rejection crashes the test run.

**Mutually recursive shapers break type inference.** `Roast → plan →
referenceRoast → Roast` made `tsc` give up on both return types. The fix is
`shapeRoastCore` — the non-recursive part factored out so the chain is acyclic.

**`graphql` is pinned to 16.** MSW bundles v16 types; v17 causes structural
conflicts at the `HttpResponse.json` boundary.

**`pnpm-workspace.yaml` has `allowBuilds: msw: false`** — re-run
`npx msw init public/` after upgrading msw.

**The verify script is `pnpm verify`, not `pnpm ci`.**

**Route modules export `Route` alongside a component**, which trips
`react/only-export-components`. Disabled for `src/routes/**`. Elsewhere, keep
pure helpers in `lib/` so component files export only components.

**`src/gql/` and `src/routeTree.gen.ts` are generated but committed.**

---

## 7. Verification limits — what has NOT been looked at

Worth knowing before you trust a screenshot:

**`main.tsx` awaits the MSW service worker before rendering.** Under headless
Chrome with `--virtual-time-budget` the worker never activates, so the page
screenshots blank. This is a harness limitation, not an app bug — with
`VITE_USE_MOCK_API=false` the shell mounts and renders correctly.

**macOS headless Chrome clamps the layout viewport to ~500px** regardless of
`--window-size`; the PNG is merely cropped to the size you asked for. A
screenshot "at 390px" is really at 500px. This nearly produced a fix for a tab
bar overflow bug that did not exist — the bar measured `125,125,125,125` in a
500px viewport, exactly correct.

**Nothing below 500px has been visually verified.** The mobile port is covered
by tests and by reading the markup, but no one has looked at it on a phone.

**The Chrome extension was not connected** in any session so far, so no
interactive verification has happened at all.

---

## 8. Running it

```bash
pnpm install
pnpm dev            # :5173, MSW-backed, 14 seeded roasts
pnpm verify         # lint → deps:check → typecheck → test → codegen:check → build
```

`.env` is gitignored and holds `VITE_GRAPHQL_URL=http://localhost:4000/graphql`.
MSW intercepts it; nothing is listening on 4000.
