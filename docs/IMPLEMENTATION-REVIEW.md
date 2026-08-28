# Roasting evidence: historical implementation review

> **Historical checkpoint:** this review records the earlier 625-test planning
> cutover. The durable runtime, rendering cutover and learning loop were
> completed later in the same milestone; `README.md` and `docs/SYSTEM.md`
> describe the current system. Sections 1–6 below are preserved as the review
> record that led to that work.
>
> The architecture amendments in §0 remain part of the milestone history.

**Branch:** `roasting-evidence` · 29 commits off `main`
**State:** `pnpm verify` green — 625 tests across 48 files, plus lint, dependency
rules, typecheck, codegen check and build.

Written for review. It is organised around the questions a reviewer would
actually ask: what did the implementation *change* about the design, what is
covered, and what is still missing.

## 0. Cold-start architecture split after this review

**Revised 2026-08-27; numeric implementation deliberately not started.** The
implementation reviewed below seeded all six M10 profiles with equal values.
That remains the current fixture state, but it is no longer the approved
cold-start architecture.

The replacement separates two facts:

- **Empirical isolation:** numeric roast evidence attached to one
  `MachineBatchProfile.id` never calibrates, averages into, interpolates into or
  otherwise alters another profile.
- **Batch-prior hypothesis generation:** versioned `m10-batch-prior-v1` may use
  an uninitialised selected profile's `nominalBatchSizeG` to author an
  independently authored `STARTING_GUESS` profile. It receives no coffee
  features, is persisted once and never runs on reads or per-coffee planning.
- **Coffee decisions:** `generic-v1` separately consumes that persisted profile,
  maps density to charge bias and moisture to early-energy bias, and records
  process/traits as context only. It never mutates the profile.

The batch prior must persist its ID/version, machine/profile inputs, typed
authored values/reasons and generated profile. The plan separately
snapshots the policy version actually invoked, its green-feature treatment and
the persisted profile it resolved. Neither policy can write `MACHINE_DEFAULT`;
the protected calibration action remains the only promotion path. Same-lot
same-profile history still supersedes the generic path, and other-lot history
remains restricted to the selected profile.

`plannedBatchSizeG` is not a second batch-prior size authority. Today's
configured-profile contract uses `MachineBatchProfile.nominalBatchSizeG` only;
arbitrary off-profile sizes remain undesigned.

No numeric constant or feature adjustment is approved by this amendment. The
contract must be reviewed before source changes.

### 0.1 Five-layer and outcome-learning amendment

The follow-up architecture freezes five responsibilities: machine prior,
coffee response model, history, roast target and outcome learning. Machine
behavior, coffee response, cup target and roast outcome must not collapse into
one opaque score.

Development and ΔBT move to the roast-target concept. Their existing flat
profile keys remain a serialization compatibility seam so historical plans and
current cup-goal outputs do not change; new domain code reads them through an
explicit roast-target adapter, and `m10-batch-prior-v1` does not author them.

Outcome learning separates structured technical observations, descriptive
sensory results and preference/target fit. Technical eligibility is evaluated
per evidence use case. No timing miss, roast threshold, defect criterion or
sensory relationship is invented by this amendment.

Future prior versions are reviewable but never automatic. A pristine generated
prior may be explicitly replaced whole. A profile with roast usage or calibrated
leaves requires a future deliberate migration; no cross-version arithmetic or
automatic merge exists.

---

## 1. What the implementation changed about the approved design

These are not restatements of the plan. Each was discovered by building the
thing, and each altered the model.

### 1.1 Sixteen of seventeen M10 stages have no clock position

`atSeconds: number | null` could not carry the sequence. Transcribing the real
run sheet showed its stages fire on **cues** — `BT 220°`, `BT ~95°`, *first
crack*, *45% through Maillard* — so `null` was carrying the entire meaning of
every one of them, and carrying it nowhere. The trigger lived in display code,
which made a saved plan **not self-contained**: rewriting that code would change
what an old plan meant.

`StepTrigger` replaced it. Reading the conditions verbatim rather than
reconstructing them turned up three shapes a scalar would have destroyed:

| The instruction says | Stored as | A scalar would have said |
|---|---|---|
| `~0:15–0:20` | `TIME_WINDOW` | `17` — a claim it never made |
| `BT ~135–140°` | `SENSOR_WINDOW` | `137` — likewise |
| `FC + 0:20` | `ROAST_EVENT` + `afterSeconds` | an absolute time that does not exist |
| Maillard rows | `PHASE_FRACTION` | a frozen temperature, detached from its anchors |

**Consequence:** `STRONGER` early energy could no longer work by delaying a step,
because there is no clock to delay. It became a setpoint override that holds
full heat one stage longer instead.

### 1.2 A phase owns how its own fraction resolves

`PHASE_FRACTION` turned out to be one shape doing two different jobs: Maillard
progress runs **between two sensor anchors** and resolves to a temperature;
development progress runs as a **duration after first crack** and resolves to a
window of seconds. Defining it as one arithmetic operation would have forced one
to be expressed as the other. `PHASE_PROGRESS_BASIS` puts the mechanics on the
phase, so a trigger carries no arithmetic and four Maillard rows do not each
restate the same rule.

### 1.3 The profile stores the relationship; the plan snapshots the result

Both, for different reasons. Keeping only the relationship means an old plan
silently re-reads today's anchors and stops describing the roast that ran.
Keeping only the result detaches the profile from its anchors, so calibrating
dry end changes nothing.

```
MachineBatchProfile   PHASE_FRACTION(MAILLARD, 0.45)     the relationship
ResolvedPlan          177.6 °C at beadProbe              the result, frozen
                      from dryEndTempC 165 · firstCrackTempC 193
                      source: starting guess
```

`177.6` inherits `STARTING_GUESS`. It looks far more exact than either anchor
and is not better evidence.

### 1.4 Source ownership had to go down to the numeric leaf

`Sourced<ControlSequence>` was too coarse. Change one setpoint from evidence and
both available labels lie: `ADJUSTED` claims the untouched values were adjusted,
`STARTING_GUESS` hides that anything changed. Calibration was worse — approving
one heater transition would have promoted **all seventeen steps** to machine
default.

`CalibrationTarget` then needed the owning container too, because early energy
being a patch created two different numbers at one address:

```
baseSequence           s6  heater   95
earlyEnergy.STRONGER   s6  heater  100
```

### 1.5 Cup-goal offsets are ranges, not scalars

Found by writing the migration-equivalence test first. **Four of the five goals
have offsets whose bounds differ** — clarity's development was `1:05–1:15`
against an omni `1:15–1:30`, ten seconds off one bound and fifteen off the
other. The scalar shape shipped in the resolver could not represent them, and an
OMNI-only test cannot see it because OMNI is `[0,0]` throughout.

### 1.6 History voting needed two permissions, not one

Only measurement-comparing shortlist questions admit a lot to the electorate,
**and** its value on the measurement that axis reads must share the target's
band. Each gate is load-bearing alone:

| Dropped | What comes back |
|---|---|
| Physical admission | Process decides **who votes** — the same backdoor, one door along |
| Band eligibility | A lot nearest by *moisture* corrects **charge** |

The counterexample: a coffee listed only as *another washed coffee* whose density
happens to sit in the target's band. `eligible()` alone returns **true** for it.

### 1.7 Branch 5 turns on history *on this profile*

A roast at 600 g is real history and belongs on an 800 g plan's screen, but the
lot is genuinely new to 800 g — the green rule is right there. A roast on **this**
profile that merely cannot be copied means the lot is *not* new here.

### 1.8 Two defects only the engine-level end-to-end gate could find

- The decision record stamped `GENERIC_V1`'s module constant rather than the
  policy actually invoked, because `choose` closes over its own version. A plan
  made under a pinned or rolled-back policy would have claimed today's version.
- `ControlStep` still carried `atSeconds` while `ResolvedStep` carried a
  trigger, so corrections operated on a shape the resolver no longer produces.

---

## 2. Live bugs found and fixed

| Bug | Where | Fix |
|---|---|---|
| Probat P12 at 600 g pooled with Kaleido M10 at 600 g, averaging their probe readings | `db.ts` built evidence candidates from `greenInGrams` | Candidates match on `machineBatchProfileId` |
| Two roasts with **no** recorded profile matched each other | `sameProfile` | `null` matches nothing, including another `null` |
| Quick entry hardcoded `batchSizeGrams: 600` | `quick-entry.tsx` | Machine → profile selection; identity passed downstream |
| Rate-of-rise gates contradicted the file's own temperatures | `run-sheet.ts` | Deleted; RoR kept as a cue |

The `null`/`null` hole is the one worth noting: it survived my first mutation
run with 32 tests passing. One unknown profile may be a Probat at 5 kg and
another an M10 at 500 g; matching them builds an evidence pool out of the single
fact that says they are incomparable.

---

## 3. Claims I withdrew

- **"Seven airflow values are unreachable."** Reported twice as a finding, based
  on a researched 10-step increment. The machine steps by 5. No value changed.
- **"`3.2 / 0.1 === 31.999999999999996`."** It is exactly `32`. The epsilon is
  needed (`2.9 / 0.1` is `28.999999999999996`) but my example demonstrated
  nothing, and the test passed with the epsilon removed until I fixed it.
- **"815 g/L is still HIGH."** It is MID. The test would have moved two
  variables and proved neither.
- **Five invented weight-loss bands**, inside a plan about not inventing numbers.
- **"A natural's sugars scorch easily"** as a machine rule.
- **"A 1000 g roast is simply longer than a 500 g roast."** Still withdrawn as
  an unsupported universal claim. Its withdrawal no longer implies equal cold
  starts: a versioned M10 policy may author batch-size-specific hypotheses while
  keeping cross-profile empirical evidence isolated.

Two guards are documented as **redundant and untestable** rather than reported as
covered: the target-null check inside `sameProfile`, and the trait-set size guard
in the shortlist. Both are implied by the comparison beneath them.

---

## 4. Method

Every module was mutation-tested: the implementation was deliberately broken in
the way a plausible future edit would break it, and the suite had to go red.
Roughly 60 mutations were run. Several **survived**, each revealing a test gap
that was then closed:

| Survived | Gap it revealed |
|---|---|
| Exact equality instead of the epsilon | The example value did not exercise it |
| `null` matching `null` in the evidence pool | Nothing tested two unrecorded profiles |
| Inline `===` instead of the shared boundary primitive | Every test used a non-null target |
| A median offered instead of a named roast | The median happened to equal the first reading |
| Two unknown processes matching | No candidate shared the unknown value |
| Early-energy calibration leaking into the base | The first mutation was a no-op |

Where the code was right and the *test* was wrong — three agreement assertions
in the history correction, and the `815` band error — the test was fixed rather
than the code bent to match.

---

## 5. What is NOT done

> Updated after the planning cutover. The **planning path is live**; the
> **rendering path is not**.

### 5.1 Done since the first draft of this section

- `heatTolerance` is **gone** — field, enum, meta table, module, form control
  and worklist copy. `src/test/cutover.test.ts` greps the repository and fails
  if any of it returns.
- `planDefaults(tolerance)` is gone with it. Plan numbers come from a
  `MachineBatchProfile`, with the cup goal contributing bound-by-bound offsets.
- **`resolvePlan()` is the live planning path.** `RoastPlan.heatTolerance`
  became `chargeBias`, a decision the profile resolves into a temperature.
- **There is no fallback.** A roast with neither a plan nor a recorded profile
  gets `null` — no targets — and the run sheet, comparison strip and plan step
  each say so rather than borrowing numbers from a classification.
- **Quick entry opens empty.** A plan draft has no numbers until a profile is
  chosen, and cannot be saved without one. Opening pre-filled from the lot was
  exactly what made those numbers look like properties of the coffee.

Two behavioural changes fell out and are recorded in tests rather than smoothed
over: drying moved from `5:00–5:20` to the profile's `5:15–5:35`, so batch 10
reads −19 s instead of −4 s, and batch 09 at +27 s is now inside tolerance where
it was flagged. The roasts did not change; what they are judged against did.

### 5.2 Rendering is still the old path

**This is the last major contradiction between the architecture and what the
operator sees.** The system produces a correct semantic plan and then projects
it back through the old M10-shaped renderer:

```
   ResolvedPlan  →  buildRunSheet  →  { heat, air, drum }  →  RunSheetView
                    ^^^^^^^^^^^^^     ^^^^^^^^^^^^^^^^^^^
                    old              fixed three columns
```

`projectRunSheet` is built, tested, mutation-checked — and **unused**.

### 5.3 The learning modules are unreachable

`shortlist`, `history-correction`, `adoption`, `weight-loss-evidence`,
`measurements`, `migrate-profile` and `process-classification` are tested and
called by nothing in the UI. This is not dead-code tidying: it is the loop that
makes the app more useful after one roast.

### 5.4 `approveCalibration` has no transport

It exists as a tested module and is not exposed to the client. Ordinary profile
updates are structurally incapable of claiming `MACHINE_DEFAULT`; that
protection is not yet reachable over the wire.

### 5.5 Persistence is the mock API

`batch-profile-store` round-trips through JSON with its own tests, and the
resolvers run against the in-memory `db.ts`. **Mock persistence only** — there
is no backend.

### 5.6 No product-level gate

`planning-lifecycle.test.ts` is an **engine-level** gate: it composes the
modules directly. Nothing yet exercises quick entry → plan → run sheet →
execution → reference as a user path.

### 5.7 Two numbers still missing

Drum **min/max RPM** are `null` pending measurement, and `M10_CONFIG.sensors`
has length one — only `beadProbe` is verified. Both stay that way until someone
reads them off the machine.

## 6. Questions the system cannot answer yet

Whether `generic-v1` chooses good first roasts on the M10.

Its band edges are authored coffee-heuristic policy. What the implementation
guarantees is that the question stays *answerable*: every decision records the
features it used, the features it ignored **with their values**, the rows and
their steps, the heuristic version, the profile revision, and the machine
configuration as it stood. A future review can ask *"did the density rule
predict good roasts?"* against records the rule cannot retroactively rewrite.

That answer should come from accumulated roast outcomes, not another design
revision.

And, after the 2026-08-27 amendment: whether the proposed numeric templates in
`docs/m10-batch-prior-v1.md` should be approved. They are not reverse-engineered
from cross-profile roast evidence. They remain a separately reviewed authored
profile-initialisation hypothesis whose outputs are labelled `STARTING_GUESS`
and whose inputs contain no coffee-specific data.
