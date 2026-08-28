# Active run sheet — design

**Status:** approved 2026-08-28, with five amendments folded in
**Slice:** the operator experience while coffee is actually roasting
**Branch:** `roasting-evidence`

The run sheet stops being a printable document and becomes the surface an
operator works from at the machine. Nothing else in the application changes
shape.

---

## 0. What this slice is, and what it is not

Six items, approved:

1. Rewrite run-sheet presentation onto `resolvedCues`; remove the fabricated
   time-derived guidance.
2. Build the active mode on the existing run-sheet route.
3. One CHARGE-zero clock.
4. Milestone controls.
5. Minimal post-drop capture.
6. Define the smallest new REST event contract for Codex — **do not implement
   persistence or domain infrastructure.**

Explicitly out of scope: any roast graph, RoR, crash/flick analysis, curve
overlay, automatic event detection, continuous telemetry of any kind. No new
top-level navigation. No new GraphQL capability.

### The audit this slice rests on

Asked to determine what already existed, the answer was: **nothing.** No roast
clock, no active-roast concept, no live capture. `grep` for `setInterval`,
`requestAnimationFrame`, `performance.now`, `elapsed`, `startedAt` and
`activeRoast` across `src/` returns nothing. CHARGE and DROP are typed into
`roast-edit-form.tsx` afterward as text. There is no second timer to conflict
with, because there is no first one.

---

## 1. Data flow

```
POST /api/plans/resolve  →  ResolvedPlan { resolvedSequence, resolvedCues,
                                           resolvedTargets, thermalExpectations }
                                    │
                    projectRunSheet(machine, sequence, cues)
                                    │
              ProjectedRunSheet { columns, rows[{ stepId, stage, condition,
                                  conditionSource, cells }], unmeasuredAnchors }
                                    │
                        ┌───────────┴───────────┐
                 RunSheetDocument          ActiveRunSheet
                 (read / print)            + guide cursor  (UI state only)
                                           + clock         (from CHARGE event)
                                           + milestones    (REST)
```

`projectRunSheet(machine, sequence, cues)` is **the** source of semantic
conditions. It already resolves `PHASE_FRACTION` through `resolvePhaseCue`,
rounds temperatures for display, carries `conditionSource` per row, and
collects `unmeasuredAnchors`. It was correct and simply never passed its cues —
`run-sheet.ts` called it with two arguments and then discarded the projected
conditions.

### Deleted

`preDry()`, `maillardAt()`, `maillardBt()`, `eta()`, `etaPair()`,
`clockRange()`, `afterFc()`, `firstCrackCell`, `dropCell`, and the seventeen-row
literal table with its hardcoded `condition` strings.

`preDry()` interpolated a clock position from a bead temperature.
`maillardAt()` converted a phase fraction into an elapsed-time window. Both
manufactured absolute times from semantic triggers, which is the specific thing
the run sheet must not do.

### Retained

Authored action prose keyed by `stepId`, degrading to `stage` when a stepId is
unknown; `RUN_SHEET_RULES`; `RUN_SHEET_CUE`.

### No ETA column

The plan's four legitimate windows — drying, Maillard, first crack,
development — come from `resolvedTargets` and move into a **collapsed "Expected
phases" section**. They are the plan's own windows, not per-step schedules.
Thirteen of seventeen rows never had a defensible time and no longer claim one.

### Cue phrasing

`describeCue` renders a temperature cue with its phase context:

```
~178°C · 45% through Maillard range
```

not `MAILLARD 0.45`, and not a bare temperature. Rounding to whole degrees
already happens in `run-sheet-columns.ts`; `177.6` never reaches the screen.
A cue whose anchor was never measured renders no temperature at all rather than
an interpolation between a real number and a guess.

---

## 2. Run-sheet modes

**Amendment 1.** Four modes, one of them new:

| Mode | Entered by | Held as |
|---|---|---|
| `DOCUMENT` | default | — |
| `READY` | operator presses *Start roast* | **UI state only** |
| `ACTIVE` | a CHARGE event exists | derived from events |
| `FINISHED` | a DROP or ABORT event exists | derived from events — terminal |

Derivation order, evaluated top-down:

```
DROP or ABORT event present   → FINISHED
CHARGE event present          → ACTIVE
operator pressed Start roast  → READY
otherwise                     → DOCUMENT
```

`READY` is pre-charge. It shows the preheat step, the expected phases, and one
full-width CHARGE control. Because it is UI state only, a refresh drops it back
to `DOCUMENT` — no roast data is lost, because in `READY` none has been
captured yet. **This is deliberate. No storage is invented to make it
survive.**

`FINISHED` is terminal: DROP and ABORT both end the session. Neither can be
undone from the active sheet; correction belongs to the later edit path.

---

## 3. Active-sheet layout

On the existing `/roasts/$roastId/run-sheet` route. Non-modal, full page.

```
ELAPSED  6:24                                    ← 56px mono, dominant
charge 0:00 · dry end 5:18 · isolated FC 8:02    ← marks, inline, permanent
─────────────────────────────────────────────────
NOW    Mid Maillard                              ← 34px bold
       ~178°C · 45% through Maillard range       ← 22px mono — the cue
       HEAT 75    AIR 45    DRUM 60 RPM          ← dynamic columns, 30px
       Aim for easing momentum; keep BT progressing.
─────────────────────────────────────────────────
NEXT · Late Maillard · ~186°C · 70% through Maillard
─────────────────────────────────────────────────
[            NEXT STEP  →            ]           ← full-width, optional
[ DRY END ][ FIRST ISOLATED CRACK ]
[ SUSTAINED FIRST CRACK ][ DROP ]  [ Abort ]
  Mark sustained first crack when cracking has clearly transitioned
  from isolated early pops into continuing crack activity.
─────────────────────────────────────────────────
▸ Expected phases   ▸ Full sequence
```

Priorities follow the brief: current action, current cue, current machine
settings, next action, captured events, secondary explanation. Everything
execution-critical sits above the fold; only the two disclosures scroll. No
hover anywhere. No modal at any point in routine roasting.

Columns come from `machine.controlChannels` ordered by `ordinal`. Heat, Air and
Drum appear because the M10 declares them — never because a component assumes
them.

### Single starting-guess banner

When `unmeasuredAnchors` is non-empty, one calm banner at the top:

> Starting guess · this batch profile has not been validated yet.

Per-row source stamps stay inside the *Full sequence* disclosure. The operator
learns the plan is unvalidated once, not seventeen times.

### Authored action prose

**Amendment 4.** Action text must not read as live telemetry, because the
application has no structured curve or RoR data. Prose is written as *intent*,
not as observation:

| Not this | This |
|---|---|
| "RoR easing step by step; BT still climbing" | "Aim for easing momentum; keep BT progressing." |
| "Bead temperature flattening, cracks slow to start" | "If momentum stalls, hold energy and airflow." |
| "Bead temperature still accelerating" | "If the climb runs hard, ease energy and raise airflow a step." |

The same rule applies to `RUN_SHEET_RULES`.

---

## 4. Guide cursor — navigation, never evidence

`guideIndex` is an index into the projected rows. **Component state only.** It
is not persisted, not sent to REST, not part of any roast record, and does not
survive a refresh.

- **Next step** advances the cursor by one. It creates no event, issues no
  request, and writes nothing. It is never interpreted later as evidence that a
  physical transition occurred.
- **Back** moves it the other way. Manual only.
- Pressing Next is **optional**. An operator who touches only the milestone
  controls roasts successfully; the granular guide is assistance.

### Milestones may move it forward only

A marked milestone maps to the first row whose trigger is `ROAST_EVENT` with
that event. If no row matches, or the match lies *behind* the cursor, the
cursor does not move. It never moves backward automatically.

FIRST ISOLATED CRACK corresponds to no authored row and so never moves it.

Skipped rows acquire nothing. There is no per-row state to acquire — which is
the structural reason the guide cannot become evidence. No timestamp is
fabricated for a row the cursor passed.

On remount the cursor re-derives by that same forward-only rule from whichever
milestones already exist.

---

## 5. The clock

One clock, zeroed at CHARGE.

Elapsed time derives from the **persisted CHARGE event**, not from component
state. That is what lets it survive in-app navigation: leaving the sheet and
returning recomputes elapsed from `occurredAt` rather than restarting a timer.

- Before CHARGE the clock reads `—`, never `0:00`. There is no elapsed time
  before there is a charge.
- CHARGE reads `0:00` by definition.
- Each milestone's displayed offset is `occurredAt − charge.occurredAt`,
  floored to whole seconds.
- Ticks once per second while `ACTIVE`. Stops at `FINISHED`.

It does not survive a hard refresh, because `db.ts:74` rebuilds from seed on
load and **no roast data survives one today**. That is the persistence decision
being made separately; this slice does not pre-empt it.

---

## 6. Milestone controls

Five observations, plus abort:

```
CHARGE · DRY END · FIRST ISOLATED CRACK · SUSTAINED FIRST CRACK · DROP
```

`FIRST_CRACK_START` in planning and development semantics means **sustained
first crack**. The control is labelled in operator language and carries the
explanation unobtrusively.

**Gating.** CHARGE and ABORT are always live. DRY END, both cracks and DROP
require CHARGE.

**Amendment 5.** DRY END is a useful **optional** milestone, not required
completion data. Nothing blocks on it, no completion percentage counts it, and
an unmarked dry end stays missing rather than being inferred. Missing remains
missing.

**Amendment 3 — double-activation resistance.** Once a live event POST
succeeds, that control must not create another live observation. It becomes
inert and displays its captured time. The control is also disabled while its
request is in flight, so a double tap cannot produce two observations of one
physical moment. Correcting a mis-marked event belongs to the later edit path
(`PATCH`), not to the active sheet.

**No confirmation, no modal, no text entry.** A tap timestamps immediately and
acknowledges inline. Abort opens an inline reason panel that *replaces* the
control block — it is not a modal, and it is not routine roasting.

---

## 7. Event REST contract

Additions to `src/shared/api/contracts.ts`, following the `resolvePlan` idiom.

**Amendment 2** — timestamp naming and the sensor model:

```ts
RoastMilestoneSchema = z.enum([
  "CHARGE",
  "DRY_END",
  "FIRST_ISOLATED_CRACK",
  "FIRST_CRACK_START",   // sustained — the name planning already uses
  "DROP",
  "ABORT",
]);

EventCaptureSourceSchema = z.enum([
  "CAPTURED_LIVE",
  "ENTERED_AFTERWARD",
  "IMPORTED_ARTIFACT",
]);

// Generic, and reuses the model charge targets already use. NOT `valueC`:
// a bare Celsius field bakes in one probe on one machine.
SensorObservationSchema = z.object({
  sensorId: z.string(),
  value: z.number(),
  unit: ChannelUnitSchema,
});

RoastEventSchema = z.object({
  id, roastId,
  milestone: RoastMilestoneSchema,
  atSeconds: z.number().int().nullable(),   // from CHARGE; server-derived
  occurredAt: z.string(),                   // when it HAPPENED
  recordedAt: z.string(),                   // when it was WRITTEN — audit
  captureSource: EventCaptureSourceSchema,
  observations: z.array(SensorObservationSchema),
  abortReason: AbortReasonSchema.nullable(),
  note: z.string().nullable(),
});
```

`occurredAt` and `recordedAt` differ for a retrospectively entered event and are
equal for a live one. Keeping both is what lets §13's missed-event recovery say
*captured live* versus *entered afterward* without inferring it.

`observations` is an array because a machine may expose several probes and an
operator may read more than one. It is empty when nothing was read. **A reading
is only ever present because someone typed it.** Nothing is inferred from
elapsed time, and nothing is derived from an image.

Abort reasons, per the brief: `MACHINE_PROBLEM`, `WRONG_COFFEE`,
`EXECUTION_ISSUE`, `OPERATOR_CHOICE`, `OTHER`.

### Endpoints

| Method | Path | Returns |
|---|---|---|
| `GET` | `/api/roasts/:roastId/events` | `RoastEvent[]` |
| `POST` | `/api/roasts/:roastId/events` | `RoastEvent` |
| `PATCH` | `/api/roasts/:roastId/events/:eventId` | `RoastEvent` |

`PATCH` is defined now for the later missed-event-recovery slice and is unused
here.

**The server computes `atSeconds`** from the roast's CHARGE event, per the
standing rule that the API owns derivation. The client sends `occurredAt` and
never an offset.

---

## 8. Minimal post-drop

After DROP, required interaction stays extremely small:

- roasted weight
- corrections / deviations
- optional note

Save is immediately available. Nothing blocks completion on colour, tasting,
technical assessment, experiment conclusion or curve attachment.

Writes go through the existing GraphQL `updateRoast`, where `roastedOutGrams`
already lives. New *capabilities* go REST; existing fields stay where they are.
No new GraphQL capability is introduced.

An aborted roast does not require DROP and skips straight to the same minimal
capture, with its reason already recorded.

---

## 9. Testing

Vitest + Testing Library + MSW, as the repository already works. Handlers for
the three endpoints go in `src/test/handlers/rest.ts`.

- **Cutover greps**, following `src/test/cutover.test.ts`: fail if `preDry`,
  `maillardAt`, `maillardBt` or a hardcoded heat/air/drum column reappears.
- **Cue honesty**: `PHASE_FRACTION(MAILLARD, 0.45)` over anchors 165/193 renders
  `~178°C · 45% through Maillard range`; a null anchor renders no temperature;
  `177.6` never reaches the screen.
- **Guide is not evidence**: N presses of Next issue zero POSTs; a milestone
  whose row lies behind the cursor leaves it; skipped rows produce no
  timestamps.
- **Double activation**: two rapid taps on one milestone produce exactly one
  event; the control is inert afterward.
- **Clock**: no elapsed reading before CHARGE; CHARGE reads 0:00; unmount and
  remount preserves elapsed because it derives from the persisted event.
- **Modes**: READY is UI-only and does not survive remount; DROP and ABORT are
  terminal.
- **Optional dry end**: a roast completes with no DRY END event and nothing
  reports it as incomplete.
- **No modal during roasting**: no `role="dialog"` appears while marking any
  milestone.
- **Finish minimality**: saving with only roasted weight succeeds.
- **Product-level gate** covering quick entry → plan → start → charge → cracks →
  drop → finish, closing the gap in `IMPLEMENTATION-REVIEW.md` §5.6.

Verification is `pnpm verify`.

---

## 10. Gaps handed to Codex

Defined here, deliberately not implemented:

1. **Event persistence and domain rules.** This slice defines the contract and
   implements it against the existing mock boundary only.
2. **`Roast.firstCrackSeconds` / `dropSeconds` now have two representations** —
   the existing GraphQL scalars and these events. Which is authoritative is a
   domain decision. A dual write would let them disagree. Nothing here writes
   the GraphQL scalars from events.
3. **`RoastStatus` has no `ABORTED`.** Representing abort as a terminal event
   avoids a new GraphQL capability, as instructed, but the enum is where it
   belongs.
4. **The guide cursor has no authoritative persistence** and is not meant to
   acquire one without a decision that it should.
