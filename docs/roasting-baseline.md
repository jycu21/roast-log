# How the app decides what to roast

**Written:** 2026-08-24 · **Revised four times the same day**
**First configured machine:** Kaleido M10 · **Its batch profiles:** 500 / 600 / 700 / 800 / 900 / 1000 g

Batch profiles belong to a machine, not to the system. See `docs/machine-model.md`.

This document has two halves.

**Part one — the architecture.** How a plan gets built, how the first roast of
an unknown coffee is chosen, and how evidence is matched. §1–§6.

**Part two — the numbers.** Every constant the app uses, and where it came
from. §7–§11.

> **Authority.** On similarity, process classification and the selection order,
> `docs/first-roast-selection.md` governs. On machines, batch profiles, control
> channels and what may travel between machines, `docs/machine-model.md`
> governs. This file defers to both.

The governing requirement, which everything below serves:

> **The system must be useful when it knows nothing, more useful after one
> roast, and increasingly specific as this exact coffee accumulates history —
> without ever pretending a guess is a fact.**

An earlier revision got good at the last clause and forgot the first three. A
system that answers "insufficient evidence" is not a roasting tool.

---

## 1. Where every number came from

Six labels. They appear in the schema, in the UI, and throughout this document.

| Label | Means |
|---|---|
| **Machine default** | Confirmed on this M10, at this batch line. |
| **Starting guess** | Opening hypothesis. Not confirmed here. |
| **Copied from roast** | Taken from one specific past roast. |
| **Measured** | Observed on this roast. |
| **Adjusted** | Copied or measured, then deliberately changed. |
| **Calculated** | Worked out from other numbers. |

A seventh state matters and is easy to miss: **calculated from a starting
guess**. A number interpolated between two anchors is only as solid as its
anchors. See §6.

### The rule this document exists to enforce

> **A published finding about coffee is not a target for your machine.**

- *Maillard browning gets going around 150 °C* — published chemistry.
- *Your M10 reads 152 °C at 800 g when the beans turn yellow* — a claim about
  your machine, probe, placement and batch mass. **Nobody has measured it.**

The first never licenses the second. A literature figure dressed as a machine
target is worse than an invented one, because it arrives with a citation.

**Evidence tiers**, kept apart: **Research** (controlled studies, trained
sensory panels — Münchow et al. is the only one here) and **Practitioner**
(Rao, Mill City, Red Fox). Where practitioners disagree, the disagreement is
the finding.

---

## 2. Batch profiles belong to a machine

**The Kaleido M10's configured profiles are exactly 500, 600, 700, 800, 900 and
1000 g.** That decision is unchanged. What changed is ownership: these are the
M10's profiles, not the system's sizes. A different machine has its own.

The evidence boundary is therefore **machine + batch profile**, not batch size
alone. See `docs/machine-model.md` §5.

These are **independent empirical configurations**. They are not points on an
evidence curve, but an uninitialised profile's starting guesses may be generated
once from its own `nominalBatchSizeG` by a versioned machine policy.

- **Never scale, interpolate, average, or borrow empirical control values
  between profiles, or between machines.** A 600 g M10 roast is not evidence for
  the 700 g M10 profile, and not evidence for 600 g on any other machine.
- A versioned batch-prior model may use the selected profile's
  `nominalBatchSizeG` to author a different `STARTING_GUESS`. That is a declared
  hypothesis, not a transfer from another profile's roast data. It receives no
  coffee features and runs only while materialising an uninitialised profile.
- A line may sit at **starting guess** rather than machine default. That is
  fine and expected. It still produces an executable roast.
- If the 800 g sequence is unknown, store an editable 800 g starting sequence.
  **Do not manufacture it from 700 g and 900 g.**

### Control increments belong to the machine

Heat, air and drum are **the M10's control channels**, not universal roast
fields — a fluid-bed machine has no drum and a gas machine measures energy in
kPa. Each machine configures its own channels with their own units and
increments (`docs/machine-model.md` §1), and every value must be a setting that
machine can accept.

**The M10, as verified on the machine:**

| Channel | Unit | Increment |
|---|---|---|
| Heat | percent | **5** |
| Airflow | percent | **5** |
| Drum | **RPM** | **10** |

Drum min and max are **not recorded** — the unit and increment are known, the
range is not, and an invented range is exactly what this document forbids.

**Correction to an earlier revision.** This file previously reported that seven
airflow values in the authored sequence (15, 25, 45, 55, 65, 75, 95) were
unreachable, on the basis of a researched 10-step airflow control. **That was
wrong.** Airflow steps by 5 and every one of those values is valid. **No
airflow value is to be changed.** Machine-observed values override published
sources, which is the same rule §1 states for temperatures.

Checked against the authored sequence: all heat values are multiples of 5, all
airflow values are multiples of 5, drum is 80 RPM throughout — a multiple of
10. The sequence is fully reachable as written.

### Two different weights

| Field | Is | Used for |
|---|---|---|
| `machineBatchProfileId` | The selected configured profile. Its persisted `machineId` and `nominalBatchSizeG` describe the machine and authored size. | Selecting the profile and bounding all numeric evidence. |
| `greenInGrams` | The actual scale reading, e.g. 598 g. | Recording what happened; weight loss. |

**Never decide which line a roast belongs to by exact-matching the actual
weight.** Today `db.ts:612` sets `batchSizeGrams: roast.greenInGrams` and
`exactBatchAndGoal` compares with `===`, so 598 g and 600 g are different
batch sizes whose roasts never pool. That is the bug this split exists to
prevent.

### Batch size is the first input

Quick entry must ask for it before anything else — it selects the line that
everything downstream reads from.

The current hardcoded `batchSizeGrams: 600` in `quick-entry.tsx:110` is not to
be fixed by hiding evidence until roast details. **Ask for the missing input.**

---

## 3. How a plan is built

Five responsibilities, applied in order. Each may only alter what it owns, and
each decision must remain explainable.

```
  M10 + profile.nominalBatchSizeG
        ↓ MACHINE PRIOR / m10-batch-prior-v1 ← initialise once
  persisted profile + green features
        ↓ COFFEE RESPONSE / generic-v1/v2 ← profile unchanged
        ↓ HISTORY ← same-profile correction; same-lot supersedes
        ↓ ROAST TARGET / cup-goal policy ← finishing intent only
  the plan
        ↓ OUTCOME LEARNING
  technical quality + descriptive result + preference / target fit
```

The two versioned responsibilities do not overlap. The batch-prior layer may
author numeric `STARTING_GUESS` values from `nominalBatchSizeG` only while the
profile is uninitialised. The coffee heuristic consumes the resulting persisted
profile and records green-feature decisions without mutating it. That profile
remains the calibration owner, and same-profile history remains the only
empirical correction pool.

The five layers are:

1. **Machine prior.** Machine plus nominal batch size produces executable
   machine/load starting behaviour. For M10 this is `m10-batch-prior-v1`.
2. **Coffee response model.** Density and moisture, plus only later approved
   morphology/process rules, choose adjustments to that persisted prior.
   `generic-v1` remains density → charge and moisture → early energy;
   process and traits are context only. Variety, origin and producer remain
   context/similarity features.
3. **History.** Relevant same-profile prior coffees may correct the first-roast
   decision. Usable same-lot same-profile history supersedes the generic path.
4. **Roast target.** The desired cup outcome owns finishing and sensory-direction
   intent, including development and ΔBT. It never rewrites machine controls.
5. **Outcome learning.** Technical quality, descriptive sensory result and
   preference/target fit are recorded separately and support the next deliberate
   experiment.

> **Machine behavior, coffee response, cup target and roast outcome are separate
> concerns. The system must not collapse them into one opaque roast-quality
> score.**

### Layer 1 — the batch-size machine line

**Definitely owns**, for that size:

- preheat and charge starting setup
- the heat / air / drum sequence
- broad phase timing expectations

**May carry starting guesses for**, without claiming them as machine facts:

- turning point, dry end and first-crack bead temperatures

That second group is the important qualification. **Dry-end and first-crack
temperatures are not universal properties of the machine** — they move with the
coffee as well as with the batch size. The line holds an opening number so
roast #1 is executable, and same-lot measurements should displace it quickly.
A line's dry-end guess is the weakest thing it owns, not a fact about the M10.

One line per batch size. Six of them. Each labelled a starting guess until its
own evidence says otherwise.

### Layer 2 — the coffee's two decisions

**This layer chooses.** An earlier revision made it advisory-only, which meant
the app declined to pick a charge temperature for a coffee it had never
roasted. That was too cautious — picking is the job.

It returns two **biases**, never numbers:

```
  chargeBias       GENTLER | STANDARD | STRONGER
  earlyEnergyBias  GENTLER | STANDARD | STRONGER
```

In `generic-v1`, charge reads density and early energy reads moisture — each
one input, and neither reads the other's. They are separate
decisions and may disagree — high moisture can justify stronger early heat
without forcing the highest charge. There is no single High/Medium/Low score
behind them; see §11.

The bias is chosen by the green-property rule, then possibly corrected by
successful roasts at the same line. Both steps are authored heuristics, both
explain themselves in plain language, and neither is presented as derived. Full
rules and six worked examples: `docs/first-roast-selection.md` §3, §4, §4b.

**The batch line resolves a bias into real machine settings.** That split is
what lets one coffee decision be correct at 600 g and 1000 g without any
cross-size arithmetic — the *choice* transfers, the *numbers* never do.

Inputs, in order of usefulness — all already on `GreenLot`:

| Property | Field | Note |
|---|---|---|
| Density | `densityGramsPerLitre` | Measured, in g/L. **Not a hardness score.** |
| Moisture | `moisturePct` | Also drives weight-loss expectations. |
| Process | `process` / `processSlug` | Free text, kept as entered; normalised into base process **and** `processingTraits[]` — two independent dimensions. See `first-roast-selection.md` §1. |
| Arrival | `arrivalDate` | **Context only. Never selects or orders.** It records when the lot reached us, not when it was harvested or how it was stored — it is not reliable crop age. |

**Origin, region, variety and producer are not physical predictors.**
"Ethiopia" must never imply a charge temperature. They serve as a tie-break
between otherwise comparable coffees, and give the explanation something human
to say. Nothing more.

### Layer 4 — roast-target / cup-goal adjustment

**Cup goal sits on top. It never selects the machine line.**

An Omni 800 g roast and a Clarity 800 g roast are the *same machine system*
with different later-roast intentions. Cup goal shifts:

- the Maillard target window
- the development target window
- the ΔBT hypothesis

**It changes targets, never control steps.** A cup goal moves what the roaster
is *aiming at* — the windows the run sheet judges the roast against — and moves
no `ControlStep.atSeconds` at all. `machine-model.md` §2 `resolvePlan()` states
this as step 3 and is authoritative on it.

The distinction is not pedantry. Development time is an outcome the roaster
steers toward by watching the roast; it is not a setpoint that can be dialled in
at 0:00. Writing a goal's development window into a control step would encode a
causal link the machine does not have, and the plan would then claim to control
something it can only measure.

**This requires a change to how cup goals are stored.** `CUP_GOAL_META` today
holds absolute times — `OMNI` says Maillard `3:05–3:25` — so one table was read
by a 500 g roast and a 1000 g roast alike, merely because both were omni.

> **Drying and Maillard expectations describe machine/load response. Deliberate
> development and ΔBT intent belongs to the roast-target baseline plus cup-goal
> policy. Their current flat profile serialization is a compatibility shape,
> not machine-prior ownership.**

The cup goal contributes **offsets** to whatever its profile holds. A batch-prior
model may propose that batch sizes differ, but it must state the versioned rule
and retain each authored value/reason. It may not consume coffee features or
disguise another profile's roast history as the basis for that difference.

**Each bound is offset separately.** Four of the five goals need it: clarity's
development was `1:05–1:15` against an omni `1:15–1:30`, which is ten seconds
off the low bound and fifteen off the high. One number per phase would reshape
four goals while an omni-only test stayed green, omni's offsets being zero.

**An offset is an authored hypothesis and stays one.** A calibrated profile base
composed with a guessed offset yields a guessed target — precise arithmetic
cannot upgrade weak evidence, the same rule that keeps a derived Maillard cue a
starting guess.

### Layer 5 — outcome learning keeps three axes

The application records three independent things:

- **technical quality / validity:** structured observations about whether the
  execution is reconstructable, reached drop, recorded required events and
  corrections, and whether explicit defects such as scorching or tipping were
  observed;
- **descriptive sensory result:** acidity, sweetness, bitterness, body,
  clarity, flavour descriptors, roastiness, aftertaste and other cup
  descriptions;
- **preference / target fit:** liked or disliked, suitability for black or milk,
  fit to the selected target, approval and reference choices.

A target timing miss means **different from plan**, not automatically a defect.
A technically sound floral, high-clarity roast may be a poor fit for `MILK` and
remain valid technical evidence. A roast someone liked may still require
technical review because scorching or tipping was observed. No universal
objective coffee score is introduced.

---

## 4. How the first roast is chosen

The core of the design. For any coffee, at any batch line, the app must produce
an executable plan. The question is only *how specific* it can be.

### The lookup, in order

**A — Same lot, same batch line. This branch changes the plan.**

Nothing generalises better than the same coffee on the same machine at the same
size, so this outranks everything below. Once it applies, the green rule does
not run at all.

It works by **copying one roast, never by averaging several**. Three roasts of a
lot are three experiments; their mean is a profile nobody ran. The machinery
already exists: `isReference`, `RoastPlan.referenceRoast`, `cuppingVerdict:
APPROVED`, `advisorState: ACCEPTED` with `previousAcceptedRoast()`, and
`buildRunSheet` already collapsing its windows to a reference roast's actuals.

**Five branches, evaluated in order.** `first-roast-selection.md` §2.1 is
authoritative and states them exactly; in summary:

| # | Condition | Basis |
|---|---|---|
| 1 | An explicit reference roast | its executed sequence |
| 2 | Exactly one approved roast | its executed sequence |
| 3 | Several approved, no reference | **none — the roaster chooses** |
| 4 | Nothing approved, but a mechanically valid previous roast with an explicitly accepted change | that roast's executed sequence + the change |
| 5 | History exists, nothing above matches | **none — the roaster chooses or adjusts** |

Branch 4 is ordinary roast #2, before anything has been cupped, and it is why
branches 3 and 5 do not swallow every uncupped lot. Branches 3 and 5 never
auto-promote an unjudged roast to reference, and never quietly re-run the
generic rule as though the lot were new — they show the history and wait for a
named action.

An earlier revision of this document said *"history exists but nothing is
approved → the plan starts from the line"*. **That was the silent fallback the
same paragraph forbade**, and it is retracted.

**B — Same batch profile, relevant coffees. This branch decides.**
The lot is new. Look **only** within the selected batch profile and build a
shortlist of coffees worth looking at.

**"Advisory only" is retracted.** It described a system that computed a
shortlist and then did nothing with it, handing the roaster the generic plan
and a list to read. A new lot always runs `generic-v1` on its own green
properties, and where two eligible lots agree, history corrects the result.

**Not a ranking and not a gate.** Two drafts failed here — first with ±25/±50
g/L and ±0.8/±1.5 pp tiers (deleted; the tight one never fired), then with a
`RANK_BY` list that never defined how density trades against moisture. Any
total ordering needs a weight, no evidence supports one, and a weight hidden in
a scoring function is worse than one in a table.

Instead: nearest by density, nearest by moisture, coffees sharing the base
process, and coffees sharing an explicitly recorded processing trait —
deduplicated by lot, each entry keeping **every** reason it qualified and
showing its actual differences. See `first-roast-selection.md` §2.2.

**Only the first two grant a vote, and then only on their own axis.** Being on
the shortlist and being allowed to correct the plan are separate privileges: a
coffee listed only for sharing a process word displays but never votes. Beyond
that, `generic-v1` reads density for charge and moisture for early energy, so a
candidate must additionally sit in the **same band as the target** on the
measurement the axis reads — the bands from §3 of
`first-roast-selection.md`, reused rather than replaced by a new threshold.
A lot may end up voting on charge only, on early energy only, on both, or on
neither. See `first-roast-selection.md` §4.

- **No hidden score**, and no claim of a "closest" coffee. The UI is called
  **Relevant coffees at this batch size**.
- **No comparability cutoff.** A short list is a display limit.
- A lot missing density or moisture cannot appear on that question. This makes
  those two the highest-value fields to enter for a new lot, and the plan step
  should say so.

**This branch changes the plan** via the two biases — through the
green-property rule, and where two eligible lots agree clearly, a history
correction. Both explain themselves and neither averages anything. See
`first-roast-selection.md` §3 and §4.

**C — No comparable history. The green rule still decides.**
No eligible lot, or none that agrees. **This is not a branch where the coffee
layer switches off.** `generic-v1` runs on this lot's own density and moisture
exactly as in B; what is missing is only the *correction*, so the green-rule
result stands unmodified.

> Lack of comparable history means **no history correction** — never **no
> coffee decision**.

The profile still resolves those biases into a complete, executable roast #1:

> Starting guess · no roast history for this coffee yet

It does **not** say "insufficient evidence" and stop, and it does **not** hand
back the profile's `STANDARD` plan unless `STANDARD` is what the green rule
actually chose.

### Worked outcomes

**A known lot** — Kenya Kiambu AA, 4 previous roasts at 800 g:

> **Why this starting plan**
> Kaleido M10 · 800 g profile
> Copied from batch 10 · your reference for this lot
> Charge 213 °C — what batch 10 actually used
> Plus one accepted change: development +10 s
> Omni goal shapes the development target, not the machine setup

Note what this does **not** say. It names one roast, not "your last 3 roasts of
this lot": a plan is copied from a single curve that actually happened, and a
summary of three is a curve nobody ran. Several same-lot roasts inform
*measurement adoption* (§10), which is a different action with a different bar.

**A new lot, with two eligible lots agreeing** — new washed Colombian, 812 g/L,
10.5%. The green rule decides, and history corrects it:

> **Why this starting plan**
> Kaleido M10 · 800 g profile · heuristic `generic-v1`
> **Charge: STANDARD → 211 °C** — green rule suggested STRONGER at 812 g/L;
> your two nearest 800 g lots by measurement both planned STANDARD
> **Early energy: STANDARD → from the 800 g profile** — moisture 10.5% is mid-band
> Washed · no processing traits recorded — shown as context, no automatic adjustment
>
> **Relevant coffees at 800 g**
> Guatemala Huehue · **nearest by density** (6 g/L denser) → planned STANDARD · cupped 85.5 (kept)
> Kenya Kiambu AA · **nearest by moisture** (0.1 pp wetter) → planned STANDARD · cupped 87.25 (kept)
> Colombia El Paraiso · another washed coffee · 31 g/L lighter, 0.7 pp wetter → shown, no vote

**A completely new lot with nothing comparable** — first ever roast at 900 g:

> **Why this starting plan**
> Kaleido M10 · 900 g profile · heuristic `generic-v1`
> **Charge: STRONGER → 213 °C** — dense at 838 g/L
> **Early energy: STANDARD** — moisture 10.4% is mid-band
> No other lots have been roasted on this profile — no history correction
> available. The green rule stands.

**The last one is the point of branch C.** An empty profile still gets a
reasoned, specific plan with a named cause for each decision — not the
profile's middle setting handed back because nothing could be compared.

### Every number answers "where did this come from?"

Not a nice-to-have. Every value on the plan and the run sheet carries its label
from §1, and the explanation card is that label made readable.

---

## 5. Evidence matching is per measurement

The current API forces one rule on everything: `batchSizeGrams + cupGoal`. Too
crude. Cup goal has nothing to do with when the turning point occurs.

`observed-evidence.ts` already anticipated this in its own header:

> "Candidate selection is a POLICY, injected. Today it is 'same batch size,
> same cup goal'. Later it will weigh density, moisture, process… The
> statistics must not care why a roast was considered comparable."

The module was right. The API flattened it. Restore the intent:

```
select comparable roasts  →  classify evidence  →  descriptive statistics
     (per measurement)         (approved /            (generic, and
                                rejected)              knows nothing
                                                       about why)
```

### The matching table

| Measurement | Batch profile | Cup goal | Coffee properties | Same lot wins |
|---|---|---|---|---|
| Turning point (time, temp) | Hard boundary | **Not a dimension** | Shortlist on density | Yes |
| Dry end temp | Hard boundary | **Not a dimension** | Shortlist on density, moisture | Yes |
| Dry end time | Hard boundary | **Not a dimension** | Shortlist on density, moisture | Yes |
| First crack temp | Hard boundary | **Not a dimension** | Shortlist on density, moisture | Yes |
| Development duration | Hard boundary | **Required** | Shortlist, weakly informative | Yes |
| ΔBT | Hard boundary | **Required** | Shortlist, weakly informative | Yes |
| Weight loss | Hard boundary | **Required** | Shortlist on moisture | Yes |

**"Shortlist on X" is not "ranked by X".** There is no ordering and no score
(§4B). It names which question selects the entry, and every entry shows the
actual difference so the reader can judge it.

**All eight are implemented — none is deferred.** The `Measurement` enum must
carry `TURNING_POINT_SECONDS`, `TURNING_POINT_TEMP_C`, `DRY_END_SECONDS`,
`DRY_END_TEMP_C`, `FIRST_CRACK_TEMP_C`, `DEVELOPMENT_SECONDS`, `DELTA_BT` and
`WEIGHT_LOSS_PCT`, each with a value extractor and a selection policy. An
earlier revision listed eight here and implemented five; the architecture must
not promise a metric the API cannot request.

Three rules govern the table:

1. **Never cross batch profiles.** Not a weighting, a boundary. The key is
   `machineBatchProfileId` as stored on the plan — never a batch size, and
   never a profile re-derived from `greenInGrams` at read time.
2. **Same-lot evidence wins,** for every measurement. If this exact lot has
   readings on this profile, those are the evidence and the shortlist is
   skipped entirely.
3. **Where coffee properties matter, build a shortlist of separately-defensible questions — do not gate on a
   tolerance.** Same reasoning as §4B: the thresholds were invented and the
   tight one never fired.

Cup goal stays a required comparison dimension for the clearly goal-sensitive
measurements — development duration, ΔBT, weight loss. It is **not** a
dimension for turning point, which is largely a property of the probe and the
mass in the drum; splitting that evidence by goal throws most of it away for
nothing.

Weight loss is shortlisted on moisture because wetter green loses more mass at the same
roast degree — which is exactly why Rao reads weight loss beside a colour
measurement rather than alone (§9).

---

## 6. A starting guess stays a guess, even when it is used indirectly

An earlier revision made the Dry end row print *"log it"* while `preDry()` and
`maillardBt()` quietly kept using 165 °C to generate eight precise-looking
bead temperatures for the Rise and Maillard rows.

**That is the same dishonesty, moved one step downstream.** Hiding the guess
and presenting its outputs as facts is worse than printing the guess, because
the reader has no way to see it happening.

Every value interpolated between two anchors inherits the weaker anchor's
label. If dry end is a starting guess, `BT ~150°` on a Rise row is
**calculated from a starting guess**, and must read that way.

Two acceptable treatments:

1. Render the derived value with its basis visible — a consistent marker, and
   a line at the top of the sheet naming which anchors are unmeasured.
2. Do not render a precise derived temperature at all until the anchors exist.

Either is fine. Silently rendering `BT ~150°` is not. The same applies to the
first-crack fallback (`DRY_END_BT + 28`) and to anything else derived from an
unmeasured constant.

---

## 7. The numbers, one by one

**Every constant below is currently global and almost all of them should be
per batch line.** See §8. They are listed here with their current single value
and where it came from.

### Charge temperature — 209 / 211 / 213 °C

`src/entities/green-lot/heat-tolerance.ts`

**Starting guess.** Rao's advice is to fix a charge temperature and keep it
constant — good advice that says nothing about which number. His published
figures (196–204 °C single-wall gas, 221–227 °C double-wall) describe machines
the M10 is not: it is electric, with an element and a hot-air fan.

Under §3 this becomes a per-line value adjusted by the coffee layer, not a
three-step ladder driven by a hand-entered classification. See §11.

### Turning point — `BT ~95°` at `0:50–1:00`

`run-sheet.ts` (`DEFAULT_TURNING_POINT = 55`)

**Starting guess. Do not change it. Measure it, per line.**

An earlier revision proposed 75 s on a "published 60–90 s" figure that came
from a content-farm page in a search summary. Withdrawn. Turning point is the
apparent low point produced by the *measurement system* — probe mass,
placement and batch mass all move it. It is the clearest per-line value in the
document, and a poor candidate for a universal one.

`turningPointTempC` already exists on `Roast` and the run sheet ignores it in
favour of a hardcoded 95.

### Dry end — `BT 165°`

`run-sheet.ts` (`DRY_END_BT`)

**Starting guess. Do not change it. Measure it, per line.**

An earlier revision proposed 152 °C, describing it as "149 rounded onto this
probe's scale" — a sentence with no possible meaning, since no such calibration
exists. The sources support only that Maillard chemistry becomes significant
near 150 °C and that yellowing is a visible colour change. Neither fixes a
bead-probe reading on an M10.

Still the most consequential number here: eight of seventeen run-sheet rows
interpolate to or from it, which is precisely why §6 exists. There is no
`dryEndTempC` field yet, so it has never been checkable.

### First crack — `193 °C` fallback

`run-sheet.ts` (`DRY_END_BT + 28`)

**Starting guess, and already half-right.** ~196 °C is commonly cited. Used
only until the lot logs a real reading, then replaced — the pattern every other
number should follow. Subject to §6: values derived from it must show it.

### Phase split — drying 52–56% of the roast

**Starting guess.** The ~50/30/20 rule of thumb is practitioner convention.
Per line, since phase proportions shift with batch mass.

### Development time ratio — 11.6% to 15.0%

**Starting guess — specifically, not invalidated.**

Rao's figure is 20–25%, with two caveats that matter: he expects a classic drum
roaster **charged above 60% of capacity**, and he writes that "if the ratio of
your burner capacity to batch size is high enough, the target DTR range should
probably decrease", giving 15% for 10 kg in a Probat UG22.

At 500–1000 g in a 300–1200 g electric fan-assisted machine his conditions do
not hold and his exception points downward. **That buys "your numbers are not
automatically wrong", not "therefore 11.6–15% is correct."**

**Do not assume a preferred DTR transfers between batch lines; evaluate each
line from its own roast evidence.**

Mill City rejects DTR targets outright and argues finish temperature carries
most of what gets tasted. Their disagreement with Rao is the useful part — it
means neither figure should print as a target.

### ΔBT — 4 to 8 °C, and what the offset composes onto

`src/entities/roast/cup-goal.ts` — **starting guess**, as the file already says
at length and honestly. The idea has practitioner support; the numbers are
yours. Under §3 these become cup-goal offsets, not absolutes.

**An offset needs a base.** `MachineBatchProfile.deltaBtC` is that base, per
profile, `Sourced` like every other profile value. A cup goal's
`deltaBtOffsetC` composes onto it. Without the base there is nothing to
compose onto, so the two must land together — the profile field is not
optional.

### Rate-of-rise gates — `6–7`, `3.5–4.5`, `2–3`

**Made up and self-contradicting. Remove the numbers, keep the concept.**

From our own constants: dry end 165 °C to first crack 193 °C across a 3:05–3:25
Maillard averages **8.6 °C/min**. On a falling curve, the start of a stretch
sits at or above that stretch's average — so dry end would read ~13–14, not
6–7. Starting from 6–7, the curve would have to climb back up to reach first
crack on time: the crash-and-recover the sheet's own rules warn against.

CoffeeMind's objection is to RoR as a universal flavour prescription and to
comparing it across machines; they are explicit that it stays useful on **one**
machine. So: **no authored RoR targets; RoR remains same-machine diagnostic
evidence** — momentum collapsing, bead temperature flattening, unexpected
acceleration into first crack.

### Heat and air steps

**Made up — from ChatGPT**, per the roaster's own account: a setting is
requested per roast, followed, the curve photographed, the next iterated.

No published source gives power and fan figures for a named machine. This is
the purest per-line value in the document and the app records none of it.

---

## 8. Constants that must become per-batch-line

Everything the machine line owns. Currently global, all of it wrong at five of
the six sizes:

| Constant | Where | Now |
|---|---|---|
| `DRY_END_BT` = 165 | `run-sheet.ts` | Global |
| `DEFAULT_TURNING_POINT` = 55 | `run-sheet.ts` | Global |
| Turning point temp = 95 | `run-sheet.ts`, hardcoded in the row | Global |
| First-crack offset = +28 | `run-sheet.ts` `maillardBt` | Global |
| Preheat 220 °C | `run-sheet.ts` row 1 | Global |
| Charge 209 / 211 / 213 | `heat-tolerance.ts` | Global |
| Drying ranges 5:00–5:50 | `heat-tolerance.ts` | Global |
| The 17-row heat / air / drum sequence | `run-sheet.ts` `rows` | Global |

**Cup goal values change shape rather than moving per profile.** `maillardRange`,
`developmentRange` and `deltaBtRange` are absolute times today; under §3 they
become bound-by-bound offsets onto the profile's own phase expectations, with
omni as the zero point. **No current number moves** — the migration changes what
*can* move later, which is that a profile may shift on its own evidence without
dragging five cup goals with it.

**Stays global:** the six labels, the evidence thresholds (§10), and the
shortlist questions themselves (§4B). The questions are global because the
*question* — "which lot is nearest by density?" — does not depend on batch
size; the profile is a hard boundary applied before any of them is asked, so
each is only ever evaluated within one profile's roasts.

The ±25/±50 g/L and ±0.8/±1.5 pp similarity tiers this sentence used to refer
to **no longer exist**; they were deleted in §4B.

---

## 9. The strongest finding, and what it does not license

Münchow et al. pooled eight sensory-panel studies and asked what predicts how
coffee tastes: **roast colour** or **roast timing**. Colour won. Among timing
variables, development time mattered more than time to first crack.

**The only research-tier evidence in this document.**

What it supports: measuring roast colour, or the closest stand-in, and treating
it as more informative than the times we currently obsess over. Weight loss is
that stand-in — already calculated, scale readings already taken, and Rao
recommends reading it beside a colour measurement.

**What it does not support: a target.** An earlier revision invented five
cup-goal bands (`CLARITY 11.5–13`, `OMNI 12–14`, …). Withdrawn. The quoted
11–13% window is light sample-roasting practice, and Red Fox — its usual
source — immediately qualifies it: different moisture shifts the useful range.

**Record weight loss, show it prominently as a measured outcome, let evidence
establish a window later.** And match its evidence on moisture (§5).

---

## 10. History never changes a default by itself

- Show observed history, with `n` and the number of distinct coffees.
- Let the roaster **explicitly** use a suggested value for this plan.
- Promote anything to a machine default only through a separate, explicit
  calibration review.
- **Never** replace a plan value with an observed midpoint silently.

`observed-evidence.ts` has said this in its header since it was written:

> "WHAT IT DELIBERATELY DOES NOT DO: decide anything… the roaster adopts it
> explicitly."

### Two different actions, two different bars

Conflating these makes same-lot adoption impossible, which an earlier draft did.

**Use for this plan** — the everyday action.

- Explicit, per plan, affects nothing else.
- **May use same-lot evidence**, which is usually the best evidence there is.
- Promotes nothing to a machine default.
- **The 6/2 threshold does not apply.** Same-lot evidence can never have two
  unique coffees — it is one coffee by definition — so requiring two would
  block adoption exactly where the evidence is strongest.
- The right bar here is per measurement and deliberately low. Showing *"this
  lot on this profile: 166, 168, 167 °C — batches 04, 08 and 10"* and offering
  to adopt **one named roast's reading** is honest; the roaster sees the whole
  sample and picks from it.
- **What is offered is a roast's value, never a summary of several.** No mean,
  no median. This is a measurement, not a plan basis, so several roasts may
  legitimately be *shown* — but the value adopted is still one that a specific
  roast actually recorded.

**Review for machine-line default** — the strong action.

- Promotes a value from starting guess to machine default for a batch line.
- **The 6/2 threshold applies here**, and this is what it was written for.
- **Must span multiple coffees**, because the claim is about the *line*, not
  about one lot. Six roasts of one coffee say something about that coffee.
- Still requires explicit approval. Nothing self-promotes.

### On the threshold itself

`SUGGESTION_MIN_ROASTS = 6`, `SUGGESTION_MIN_COFFEES = 2`. **Product policy, not
a statistical result** — the module's own comment says so, and says why: there
is no sample size at which a personal roast log becomes significant.

- It gates **machine-line calibration review**, and nothing else.
- **Not reused automatically for every measurement.** Different measurements
  have different variance and different selection rules (§5).
- **Thin evidence stays visible in both cases.** Below any bar it is shown and
  not offered. Hiding it teaches nothing; offering it is false precision.

---

## 11. "Heat tolerance" — misleading, and about to be redundant

The app asks the roaster to classify each lot as High / Medium / Low **heat
tolerance**, with a confidence rating, and derives charge and drying from it.

Two problems.

**It is not a measured property.** We do not measure heat tolerance. The field
asks the user to assert something the system then treats as fact — the same
pattern this whole document exists to correct, in the one place it was aimed at
the user instead of at a constant.

**Under §3 and §4 it is redundant.** Heat tolerance is a hand-entered stand-in
for exactly what the coffee-adjustment layer now does properly, from measured
density, moisture and process. The tip in `heat-tolerance.ts` admits it:

> "Dense, fresh, washed = High. Wet-hulled, older, or low-density = Low."

That is a similarity lookup written as a user question. The lookup does it
better, from numbers rather than from a guess.

### What replaces it

**Two independent decision categories, not one property.**

| | Driven by, in `generic-v1` | Values |
|---|---|---|
| `chargeBias` | **Density only** | GENTLER / STANDARD / STRONGER |
| `earlyEnergyBias` | **Moisture only** | GENTLER / STANDARD / STRONGER |

**Neither is reduced by process, and neither reads the other's input.** An
earlier revision had charge *"reduced by scorch-prone processes"* and early
energy *"reduced by low density"*. Both are removed. The first asserted a
causal claim about naturals that nothing in this system has earned; the second
re-coupled the two axes through the back door, after the paragraph below
explains that decoupling them was the entire point. In `generic-v1` process is
displayed as context and moves nothing. See `first-roast-selection.md` §3.

The single High/Medium/Low field could not express a coffee that wants a gentle
charge but strong early heat — a real combination, and one the old model
silently flattened.

- **The user stops asserting anything.** No classification to enter and no
  confidence rating to guess at. The rule reads density, moisture and process,
  which are measurements.
- **These are decision categories, never measured bean properties.** They must
  not be described as something the coffee *has*.
- Keep a manual override for when the roaster knows something the numbers do
  not. Label it *adjusted*.
- User-facing wording: **First charge**, **Starting heat choice**, **Starting
  plan**, **Why this plan**.

### Two things to be aware of before this starts

1. **`heatTolerance` touches 23 files** outside `src/gql` — schema, `GreenLot`,
   `RoastPlan`, the lot editor, the plan step, the comparison strip, the run
   sheet, and the worklist's "Re-check bean hardness" panel, whose entire
   premise is that the classification is sometimes wrong. Under §4 that panel
   arguably becomes "this lot's roasts disagree with its neighbours", which is
   a better question.
2. **This overrides a design decision, in three documents.** `SYSTEM.md`
   mentions heat tolerance in **five** places — the §2 vocabulary row, §2's
   charge-consequence sentence, §5's "heat tolerance sets charge and drying",
   §6's *Re-check heat tolerance* worklist panel, and §8's note on what the
   backend spec predates. `docs/HANDOFF.md` mentions it in three (lines 58, 63
   and 112), and reads *backwards* if edited carelessly: its table exists to
   record that an older design doc was wrong and "heat tolerance" was right,
   which this change inverts. Mark those rows superseded rather than rewriting
   what a past document said. All of it moves in one change, or the documents
   contradict each other.

---

## 12. Questions that were open, and how they closed

1. **What does the coffee layer adjust, and by how much?**
   **Closed: it chooses two discrete biases.** Not a bounded numeric nudge —
   `chargeBias` and `earlyEnergyBias`, each `GENTLER`/`STANDARD`/`STRONGER`,
   resolved into numbers by the machine's batch profile. No bound was ever
   needed, because the layer never produces a number to bound.
   See `first-roast-selection.md` §3 and §4.

2. **Process families.**
   **Closed: two independent dimensions**, not one flat list. Base process
   (`WASHED`, `NATURAL`, `HONEY_PULPED_NATURAL`, `WET_HULLED`,
   `UNKNOWN_OTHER`) and **`processingTraits[]`** — a list of
   `{ type, label? }`, zero or more per lot, with `OTHER` + free text as the
   escape hatch. There is **no fermentation enum and no `UNSPECIFIED` value**:
   an empty list is the representation of nothing stated, and a named "nothing
   stated" member would be a second spelling of that fact which sorts and
   matches like a real one. Anaerobic is a treatment that coexists with a base
   process, not a peer of washed and natural. Unrecorded contributes **zero**
   process evidence — neither a wildcard nor an unknown-only island. Free text
   is kept as entered. See `first-roast-selection.md` §1.

3. **Batch-prior generation.**
   **Reopened and bounded on 2026-08-27.** The previous identical-seeding rule
   conflated evidence isolation with hypothesis generation. The M10 may use
   an uninitialised selected profile's `nominalBatchSizeG` through versioned
   `m10-batch-prior-v1` to create distinct starting guesses. No numeric rule is
   approved by this documentation change.

   Every result remains **"Starting guess"** and records the model ID/version,
   exact machine/profile inputs and each typed authored value/reason. It is
   persisted once, never regenerated on reads or per-coffee planning, and
   receives no green-coffee input. Cross-profile empirical evidence remains
   forbidden, and only explicit calibration may promote one numeric leaf to
   machine default.

   The first closed numeric proposal is documented in
   `docs/m10-batch-prior-v1.md`. It remains a review candidate, not an
   implemented or approved default.

### Still genuinely open

- **The design canvas says heat, air and drum are fixed for the M10.** The
  six-profile architecture says the opposite: a machine declares its own
  channels, and each profile holds its own numbers. The claim sits at
  `docs/design/roast-log.dc.html` lines **864** and **2006** — a static footer
  and a template string, both of which render. `SYSTEM.md` treats the design
  markup as authoritative, so both need retiring in the same change as the heat
  tolerance entries above.

---

## 13. A note on the review that produced this revision

An earlier review cited decisions **D7, D9, D10.4, D10.5**, plus
`RoastCorrection`, `protocolVersion`, batch slots and a "machine skeleton".
None exist in this repository — checked across all markdown, TypeScript,
GraphQL and HTML outside `node_modules`. The only spec present is
`docs/superpowers/specs/2026-08-05-roast-log-api-design.md`, a backend design
with §-numbered sections and none of that content. The roaster does not
recognise the numbers either.

The ideas were sound; the section numbers appear to have been confabulated
around them. Two are adopted here on their merits, as decisions made
2026-08-24:

- **Planned controls on the plan, deviations as corrections.** `HOLD_HEAT +20s`
  carries the information without duplicating seventeen rows per record.
- **Observed history displayed beside a plan value, adopted explicitly.** Not
  even new — `observed-evidence.ts` has said it from the start.

The lesson generalises the rule in §1 one level up: **a citation is not
evidence until the source has been read.** That holds for a spec section as
firmly as for a roasting temperature.

---

## Sources

**Research**

- Münchow, Alstrup, Steen & Giacalone, *Roasting Conditions and Coffee Flavor:
  A Multi-Study Empirical Investigation*, Beverages 6(2):29, 2020 —
  https://www.mdpi.com/2306-5710/6/2/29

**Practitioner**

- Scott Rao, *Development Time Ratio* — https://www.scottrao.com/blog/2016/8/25/development-time-ratio
- Scott Rao, *Color Measurement: Best Practices* — https://www.scottrao.com/blog/color-measurement
- CoffeeMind, *Why Rate of Rise is a bad reference point* — https://coffee-mind.com/why-rate-of-rise-is-a-bad-reference-point/
- Mill City Roasters, *What's the best Roast Development Time (DTR) and Finish Temperature?* — https://millcityroasters.com/blogs/coffee-articles/whats-the-best-development-time-dtr-and-finish-temperature
- Red Fox Coffee Merchants, *Sample Roasting* — https://redfoxcoffeemerchants.com/sample-roasting/
- Perfect Daily Grind, *A Guide to Bean Temperature & The Coffee Roasting Curve* — https://perfectdailygrind.com/2020/02/bean-temperature-the-coffee-roasting-curve-and-roast-graph/
- Perfect Daily Grind, *Coffee Roasting Basics: Turning Point* — https://perfectdailygrind.com/2017/02/coffee-roasting-basics-a-video-explanation-of-turning-point/

**Machine**

- Kaleido Sniper M10 specification (300–1200 g, 2500 W, direct-fire plus
  hot-air) — https://kaleido-sniper.com/products/kaleido-sniper-m10-dual-system-electric-heating-professional-coffee-roasterkaleido-system-artisancontrol-direct-fire-heating-500-1200g

**Withdrawn**

An earlier revision cited a "60–90 s turning point" and a "149 °C dry end" as
published targets for this machine, and invented five weight-loss bands. All
withdrawn. None supports a constant in this codebase.
