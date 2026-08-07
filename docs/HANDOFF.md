# Handoff — where the Roast Log work stands

**Last session ended:** 2026-08-07
**Baseline commit:** `d7f87ad` on `main`, plus uncommitted work for tasks 24–26 and 28
**State:** 106 tests passing, lint clean, `depcruise` clean, `tsc -b` clean, `pnpm build` clean

**Tasks 24, 25, 26 and 28 are done. Task 27 — the mobile frame — has not been
started.** §4 below has been rewritten to match.

One caveat on 28: the markup audit was done against
`docs/design/roast-log.dc.html` line by line, but the **visual** re-verification
at desktop and 390×844 was not — the Chrome extension was not connected in that
session. Nothing is known to be wrong; it simply was not looked at.

---

## 1. Read these first, in this order

| File | What it is |
|---|---|
| `scaffold.md` | The authoritative frontend spec. Written as instructions to the agent, not documentation. §-references throughout the codebase point here. |
| `docs/design/roast-log.dc.html` | **The design. Read-only source material to be ported, not redesigned.** 1,788 lines. Copied into the repo because the scratchpad it lived in is session-scoped and gets wiped. |
| `docs/superpowers/specs/2026-08-05-roast-log-api-design.md` | The API design. Approved, reviewed, not implemented. |
| `schema.graphql` | The GraphQL contract. Authored locally; codegen reads it. |

The design is also live at
`https://claude.ai/design/p/3340f162-5e77-4fac-ba05-0b09e76ad014?file=Roast+Log.dc.html`
via the `claude_design` MCP (`DesignSync`, `get_file`). As of 2026-08-06 the
checked-in copy was byte-identical to the remote — re-fetch and diff before
assuming it has changed.

## 2. The standing instruction

> "port all design choices, then only fit architectural decisions in, DO NOT
> change the original design"

and later, emphatically:

> "please follow EXACTLY the design"

The user has twice caught deviations that were introduced as "deliberate
improvements". **Do not redesign.** Where the design and `scaffold.md` conflict,
raise it rather than resolving it silently — §3 records how the four existing
conflicts were settled.

Audit against the **markup**, not against screenshots. Eyeballing a screenshot
missed six deviations in a single table.

---

## 3. Decisions already made — do not re-open

| # | Decision | Why |
|---|---|---|
| 1 | **Filters are multi-select**, though the design uses radio | User overrode the design here explicitly: "for the use case of functionality ill still have to go with multi select, lets change architecture" |
| 2 | **Quick entry follows the design** — local-state overlay, not a route | User: "yes follow design and do the quick entry" |
| 3 | **`/roasters/$roasterId` deleted** | The design has no per-machine page. `scaffold.md` §2 names the file, but design fidelity won. Roast count is now plain text. |
| 4 | **Lot form has no stock field; `logRoast` does not decrement stock** | Design hint says "Weights and stock come later". User: "logroast decrement can come in the future when i need it, for now i dont need it" |
| 5 | Roast log is the design's **two-pane layout**; the split begins at the table header row, with masthead/chips/filter bar full width above it | Restored after being wrongly ported as a centred modal |
| 6 | Pane is **resizable** (360–760px, default 460, persisted to `localStorage`) and **sticky** with internal scroll | User request, beyond the design |
| 7 | Row links use `resetScroll={false}` | Selecting a row must not jump to the top |

### Deliberate deviations from `scaffold.md` (all commented in place)

- `.dependency-cruiser.cjs` allows **entity → entity** imports. §2 says
  "entities/ may import from shared/ only", but §2 also puts `measurement/`
  inside `entities/` as shared vocabulary, which makes the literal reading
  unusable. entity → feature and entity → route stay forbidden.
- `features/worklist/` exists although §2's feature list omits it. §8's build
  order includes it, and it is one of the four tabs.
- `green-lots/new` route added. `roasts/new` has been deleted (task 24).
- `shared/nav/quick-entry-intent.ts` is a context above the router. §2 has no
  slot for it; it exists because one button appears in two features and the
  thing it opens is state rather than a route.

---

## 4. Outstanding work

**One item left: 27.** Everything below the horizontal rule in this section is
what 24, 25, 26 and 28 turned out to mean — kept because the reasoning is what
you would otherwise have to rediscover, and because three of the decisions
depart from what this document originally said to do.


### 24 — Quick entry → overlay (done)

`src/routes/roasts/new.tsx` is gone. `QuickEntry` is the design's 560px centred
overlay, opened from state rather than a URL, and it asks for **only** a bean
and a photo — no roaster, no weights, no date field, because that is what the
design draws and the whole point is logging mid-roast.

Three things worth knowing:

- **`Query.nextBatch: String!` was added to `schema.graphql`** for the badge.
  Batch numbering is the server's, and a filtered log cannot know the highest
  batch. `use-log-roast.ts` derives the next value from the payload rather than
  evicting, so reopening the form does not wait on a round trip.
- **Saving with the box empty files the roast under "Untitled lot"**, exactly as
  the design's `addDraft` does. It is deliberate and commented. If it turns out
  to be annoying in real use, the fix is one line — but it was ported as drawn
  rather than quietly improved.
- **`src/features/roasts/lib/curve-photo.ts` is the photo seam.** It returns a
  `blob:` URL today. Swapping it for the API spec's presigned R2 PUT is a
  one-function change, and it is the only place a File becomes a URL.

`shared/nav/quick-entry-intent.ts` exists because Today's identical **Log
roast** button lives in another feature and features cannot import each other.
It carries a boolean across the navigation, nothing else.

### 25 — Filters, sort and labels (done)

Fields are now exactly Process / Batch size / Roaster / Origin / Status /
Roasted. The invented "Bean / lot" field is gone: the design filters to a lot
through the **search box**, which is what the lot sheet's "See its roasts"
writes. `?bean=` still parses and `Clear all` still clears it.

A date range is one token reading `Roasted is between 2026-07-24 → 2026-08-01`,
not two. Only Roasted and Bean sort.

**`avgLabel` was NOT added.** This document asked for it, but it is dead code in
the canvas — `desk()` computes it and no markup ever renders it. Adding a place
to show it would have been inventing UI. Grep `c.avgLabel` in the design if you
want to confirm before re-opening this.

### 26 — Green lots table and lot sheet (done)

Table matches the design's grid and type. The score bar is gone. The process
field is chips + type-to-find + `Create "X"` + Enter, replacing the
`<datalist>` — a datalist cannot say "this word is new", which is the one thing
the field exists to say. `See its roasts →` jumps to `/roasts?q={lot name}`.

The **"Green on hand (g)" field and `remainingGrams` are gone from the form
schema entirely.** `GreenLotInput.remainingGrams` is optional and the mock only
applies it when present, so omitting it preserves whatever the server holds
rather than zeroing stock on every save.

Covered by `src/features/green-lots/components/green-lot-sheet.test.tsx`.

### 28 — Worklist and roasters markup check (done)

The Today page was missing **both** panels under the board, not just
`d.recent` — "Recently cupped" (six, newest first) and "Average score by lot"
(with the 80–90 bar). Both are now in `WorkListQuery`. The ready-to-cup column
is signal yellow as drawn, and the third line of each card (date · machine) is
gone: the design carries only batch, bean and the server's note.

The eyebrow is `Saturday 01 August` via a new `formatWeekdayDate`, not `01 AUG`.

Roasters was already a faithful port; only three spacing values moved.

---


### 27 — Mobile 4B frame (large — never ported at all)

Design source: `mobile()`, and all markup under `m.*` conditions. Frame is
390×844.

- Screens: `isToday`, `isLog`, `isDetail`, `isLots`, `isRoasters`, `isEntry`,
  `isEdit`, `isCup`, `isLotForm`.
- **Detail page has Roast / Notes tabs** (`m.tabRoast`, `m.tabNotes`), 3px ink
  underline on the active one, transparent on the other. The `rule-b-tab` and
  `rule-b-tab-off` utilities already exist in `index.css` for this.
- `showTabs` — the bottom tab bar is **hidden** on entry, edit, cup and lot.
- Today board groups by action, not status: `Cup now` (ready), `Add details`
  (draft), `Wait` (resting), each with a zero-padded count and per-item notes
  ("Rested and waiting on the table", "Photo attached · curve points missing",
  "Degassing — 4 days left").
- `todoCount` = roasts whose status is not `cupped`.
- Entry, edit, cupping and lot are **full pages** on mobile, not overlays.

Some of this already works responsively (the roast pane becomes a full-screen
sheet below `lg`). The tabs, the grouped Today board and the full-page forms do
not exist.

---

## 5. Gotchas that cost time — do not rediscover these

**Tailwind v4 scans source text.** `lg:${COLUMNS}` produces a class the compiler
never sees, so the style silently never applies. Write variants out in full. This
broke the roast table's desktop grid once already; see the comment above
`ROW_GRID`.

**Apollo's store field name is `roasts:{}`**, not `roasts({})`. Matching a
literal breaks on upgrade. Use `isUnfilteredList()` in
`features/roasts/hooks/use-log-roast.ts`.

**The codegen client preset strips `__typename` from result types**, but Apollo
needs it at runtime to normalise an optimistic write. Hence the single
documented `as LogRoastData` cast in `quick-entry.tsx`. Without it
`cache.identify` returns undefined and the update callback silently does
nothing.

**Mutation promises must go through `onSaved()`** (`shared/lib/on-saved.ts`).
Apollo rejects `mutate()` on a GraphQL error; an unhandled rejection crashes the
test run.

**`graphql` is pinned to 16.** MSW bundles v16 types and v17 causes structural
type conflicts at the `HttpResponse.json` boundary.

**`pnpm-workspace.yaml` has `allowBuilds: msw: false`** — the service worker is
committed in `public/`. Re-run `npx msw init public/` after upgrading msw.

**The verify script is `pnpm verify`, not `pnpm ci`** — `ci` collides with
pnpm's own built-in and runs an install instead.

**`Query.nextBatch` is a field this frontend added to `schema.graphql`.** It is
not in the API design spec's resolver list yet — add it when implementing.

**Route modules export `Route` alongside a component**, which trips
`react/only-export-components`. Disabled for `src/routes/**` in `.oxlintrc.json`.

**`src/gql/` and `src/routeTree.gen.ts` are generated but committed.** CI
typechecks before it builds and `tsc` cannot produce either.

---

## 6. Running it

```bash
pnpm install
pnpm dev            # :5173, MSW-backed, 14 seeded roasts
pnpm verify         # lint → deps:check → typecheck → test → codegen:check → build
```

`.env` is gitignored and holds `VITE_GRAPHQL_URL=http://localhost:4000/graphql`.
MSW intercepts it in dev; nothing is listening on 4000.

---

## 7. After the frontend port: the API

`docs/superpowers/specs/2026-08-05-roast-log-api-design.md` is approved and has
been through one external review round (eight findings, all applied — see §3 and
§12 of that document).

Sequence starts with **milestone 1: move `src/` → `apps/web/`**. Do that *after*
tasks 24–28, so the churn happens once. Paths that move with it are listed in §4
of the spec.

Still open in that spec:

- A **custom domain on Cloudflare** is a prerequisite for the Access topology.
  Unanswered whether one exists.
- **Real roasters and green lots** are needed for the seed — machine names and
  types, and lot reference records. No stock figures.
- Row-value comparison (`WHERE (a, b) < (?, ?)`) is unverified on D1; the
  fallback form is documented and safe.
- FTS5 is documented as supported but unexercised; it is deliberately deferred
  until `LIKE` search is a measured problem.

---

## 8. Task list

The numbering 24–28 is referenced throughout the conversation history and this
document. 24, 25, 26 and 28 are complete. **27 is the only one left**, and it is
the largest of the five — recreate it from §4 if the new session has no task
list.
