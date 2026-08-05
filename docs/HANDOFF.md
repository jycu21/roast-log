# Handoff — where the Roast Log work stands

**Last session ended:** 2026-08-06
**Baseline commit:** `49d6db6` on `main` — 110 files, working tree clean
**State:** 96 tests passing, `tsc -b` clean, `pnpm build` clean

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
- `green-lots/new` route added. `roasts/new` also exists but **is to be deleted
  in task 24**.

---

## 4. Outstanding work

Five items. Sizes are honest; **27 is genuinely large**.

### 24 — Quick entry → overlay, delete `/roasts/new` (small)

Design source: `desk()` → `addOpen`, `lotOptions`, `isNewLot`, `nextBatch`;
markup under `<sc-if value="{{ c.addOpen }}">`.

- Local state on the roast log, **not** a route. Delete `src/routes/roasts/new.tsx`.
- Centred overlay, `rgba(17,17,16,0.55)` backdrop, **560px**, 2px ink border,
  34px padding, 22px gap. (Note: `Modal` already takes a `width` prop.)
- Title "Quick **entry**" at 32px/700/-0.025em with "entry" in weight **300**.
- Signal-yellow badge "Batch {nextBatch}", 11px/0.14em/uppercase/600, 4px 8px.
- Label "Bean / lot — pick or type a new one", 9px/0.18em/uppercase/muted.
- Input: 1px ink bottom rule, 20px, placeholder "Search your green lots…".
- Lot list: **max 8**, 1px soft border, `max-height: 168px`, scroll. Each row is
  `grid-template-columns: 1fr auto`, 10px 12px padding, hair bottom rule,
  **signal background when it is the current draft**; shows bean plus
  `origin · process`.
- `isNewLot` indicator when the typed name matches no lot.
- Photo attach is the whole point of this screen — the user logs a bean and a
  curve photo mid-roast and fills the rest in later.

### 25 — Filters, sort and labels (small)

Design source: `desk()` → `FIELDS`, `activeFilters`, `emptyLabel`, `avgLabel`,
`sortCol`.

- Filter fields are exactly **Process, Batch size, Roaster, Origin, Status,
  Roasted**. **Remove the "Bean / lot" field** — I invented it; the design has
  no such filter.
- Token operators: `is`; for dates `is between` / `is after` / `is before`, with
  the two dates joined by `"  →  "` (two spaces either side).
- Batch size values format as `600 g`; status values format via `STATUS[k].label`.
- `emptyLabel`: `No roasts match “{query}”` when a query is set, otherwise
  `No roasts match these filters`. Current copy is `No roasts match.` — wrong.
- `avgLabel`: mean cupping total across **filtered, scored** roasts, `"—"` when
  none.
- **Only Roasted and Bean are sortable.** Remove the DTR and Cup sort headers —
  they are plain `<span>`s in the design.
- Keep multi-select (decision 1) — this task is about which *fields* exist and
  how tokens read, not about reverting to radio.

### 26 — Green lots table and lot sheet (medium)

Design source: markup under `<sc-if value="{{ isLots }}">`, plus `lots()`,
`lotSheet()`, `procField()`, `lotComparator()`.

Table — every one of these is currently wrong:

| Element | Design |
|---|---|
| Eyebrow | `Origin · process` (currently "Green coffee · stock") |
| Button | `+ Add green lot`, `+` glyph at 19px/400, `margin: -2px 0 0 0` (currently "Add lot") |
| Grid | `1fr 180px 150px 96px 96px 110px 96px`, rows `padding: 18px 40px` |
| Bean | 18px/600/-0.015em, with `l.sub` beneath at 11px muted |
| Origin | 13px |
| **Process** | **10px / 0.12em / uppercase / 600 / brass `#9C7C33`** |
| Roasts | mono 14 right, zero-padded |
| Scored | mono 12 muted right, and the value is the string `"2 scored"` |
| Spread | mono 13 muted right |
| Avg | mono 20/600 right — **no score bar.** Remove the one I added. |

All seven headers sort, via `lotSortCols`. `l.sub` reads "Best batch 08 at 88.00
· last roasted 01 AUG", or "N roasts logged, none scored yet", or
"Arrived {date} · not roasted yet" / "not roasted yet".

Sheet (780px):

- `procField` — process **chips**, type-to-find input, `Create "X"` affordance,
  Enter picks the exact match or the first result. Currently a `<datalist>`.
- Title `Edit lot` / `New lot`; save label `Save changes` / `Save lot`.
- Hint: `Renaming updates every roast logged under this lot.` when editing,
  `Weights and stock come later — this is the reference record.` when new.
- `canSave` gated on a non-empty name.
- **`viewRoasts`** — jumps to the roast log filtered to that lot. This is the
  "a lot filters the log" behaviour named in the design's own header text.
- **Remove the "Green on hand (g)" field** — see decision 4.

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

### 28 — Worklist markup check and final verification (small)

- Check the desktop Today page against the markup, including `d.recent` — the
  six most recently cupped roasts, which the current port omits.
- Re-verify every surface visually at desktop and 390×844.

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

The session task list carried items 24–28 with the detail above. If the new
session has no task list, recreate it from §4 — the numbering is referenced
throughout the conversation history and in this document.
