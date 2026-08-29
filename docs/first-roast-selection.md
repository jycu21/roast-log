# Choosing the first roast for a coffee we have never roasted

**Written:** 2026-08-24 · **Reconciled** the same day
**Authority:** on the coffee heuristic, similarity and process classification,
**this document wins** over `docs/roasting-baseline.md` and the implementation
plan. On machines, batch profiles and control channels, `docs/machine-model.md`
wins over this one.

**Scoping note.** Where this document says *"same batch line"*, the domain model
means **same machine + same batch profile**. The shorthand is fine for a
single-machine roaster; the boundary is the pair. See `machine-model.md` §5.

Companion to `roasting-baseline.md` §4. Nothing implemented.

---

## 0. The governing rule

> **For a coffee with no same-lot roast history, green properties choose the
> initial charge and early-energy biases. Successful coffees at the same batch
> line may correct those choices when the evidence is clear and explainable.
> Once same-lot history exists, that direct evidence takes priority.**

This replaces an earlier, over-cautious rule that said cross-lot similarity was
advisory only and changed nothing. That was wrong in one specific way: **the
app is expected to choose a first charge temperature and early heat setting for
a coffee it has never roasted.** Handing back the generic line plan and a list
of neighbours is not making that choice.

What has *not* changed, and is not up for redesign:

- Six independent batch lines. No cross-size maths, ever.
- Same-lot controlled iteration — copy one roast, one accepted change.
- Explicit machine-line calibration as the only path to a machine default.
- Every number says where it came from.

### The mechanism that makes this safe

**Coffee and history decisions remain discrete.** The green-feature and history
layers return biases:

```
  chargeBias     GENTLER | STANDARD | STRONGER
  earlyEnergyBias  GENTLER | STANDARD | STRONGER
```

They **never** infer `213 °C` or `heat 80` from another roast. Before any
coffee is planned, the selected M10 profile may have been initialised once by
`m10-batch-prior-v1` from its own `nominalBatchSizeG`. The persisted batch
profile then resolves coffee and history biases against that labelled starting
basis without being mutated by either decision layer.

This is what lets the same coffee decision be correct at 600 g and at 1000 g:
the *choice* may be the same while independently materialised profiles hold
different batch-specific starting numbers. **No empirical number transfers
between the profiles.** Using a profile's nominal size in a versioned batch
prior is not averaging, interpolating or calibrating from another profile's
roast history.

**These are decision categories, not measured bean properties.** There is no
"heat tolerance" score behind them, and they are not two names for one axis —
see §3.

---

## 1. Process, normalised in two dimensions

Free-text `process` is kept exactly as entered, for display and history. These
classifications sit beside it and never replace it.

### Base process

| Value | Covers |
|---|---|
| `WASHED` | Washed, fully washed, wet process |
| `NATURAL` | Natural, dry process |
| `HONEY_PULPED_NATURAL` | Honey (all colours), pulped natural, semi-washed |
| `WET_HULLED` | Wet-hulled, giling basah |
| `UNKNOWN_OTHER` | Anything unrecognised, **including a bare "Anaerobic"** |

### Processing traits — a list, not one enum

A lot carries zero or more traits, each `{ type, label? }`:

`ANAEROBIC` · `CARBONIC_MACERATION` · `EXTENDED_FERMENTATION` ·
`YEAST_INOCULATED` · `THERMAL_SHOCK` · `CO_FERMENTED` · `DECAF` ·
**`OTHER` + free-text label**

**An empty list is the default**, and it means *nothing was stated* — never
"conventional". A lot entered as *"Natural"* tells us its base process and says
nothing whatever about fermentation; recording it as conventional would assert
a fact nobody entered, in a field nobody would think to check.

`OTHER` + `label` is the escape hatch: a method nobody has named yet is stored
without a schema change. See `machine-model.md` §2 and Example I.

Only explicit information contributes evidence — and in v1, traits contribute
**nothing automatic at all** (§3). They are displayed as context.

The two dimensions are **independent**. Anaerobic is a fermentation treatment
that coexists with a base process, not a peer of washed and natural. An
anaerobic natural belongs with naturals; an anaerobic washed belongs with
washed. One flat "Anaerobic" bucket would put those two together, and they do
not behave alike in the drum.

### Unrecorded contributes nothing

**There is no `UNSPECIFIED` value.** An empty `processingTraits[]` *is* the
representation of nothing stated, and adding an enum member meaning "nothing
stated" would create two spellings of one fact — one of which sorts, groups and
matches like a real value. The list is the model; its length is the answer.

`UNKNOWN_OTHER` and an empty trait list are **neither wildcards nor islands**. A
coffee with unknown process is not "similar to everything" and not "similar only
to other unknowns". Process contributes **zero** to its shortlist, which
proceeds on density and moisture, and the explanation says so.

### Worked examples

**A plain natural** — *"Natural"* → `NATURAL`, `processingTraits: []`.
Base process places it with naturals. No trait was stated, so no trait
contributes — not because ordinary fermentation was confirmed.

**An anaerobic natural** — *"Anaerobic Natural"* → `NATURAL` +
`[{ type: ANAEROBIC }]`. Base process places it with naturals. The shared trait
then favours other anaerobic naturals. It is **not** pulled toward an anaerobic
washed merely because both are anaerobic.

**A wet-hulled coffee** — *"Wet-hulled"* → `WET_HULLED`, `processingTraits: []`.
Its own base family, and the family most likely to have no close neighbour in a
small inventory. Fine: the shortlist still returns whatever coffees exist and shows
how far away they are.

**A coffee with unknown process** — *"Experimental"*, or blank →
`UNKNOWN_OTHER`, `processingTraits: []`. Shortlisted on density and moisture
alone. The explanation reads *"process not recorded — listed on density and
moisture only."*

The seeded Colombian, entered as *"Anaerobic"* with no base, classifies as
`UNKNOWN_OTHER` + `[{ type: ANAEROBIC }]`. Correct behaviour on incomplete information —
and a prompt to record *"Anaerobic Washed"* rather than to make the matcher
guess.

---

## 2. The selection order

```
1. batch profile           HARD BOUNDARY. Never crossed, never interpolated.
2. same lot on it          First priority. Changes the plan — see §2.1.
3. density + moisture      PRIMARY. Builds the shortlist AND grants the vote.
4. base process            Context. Adds a candidate. Grants no vote.
5. shared processing traits  Context. Adds a candidate. Grants no vote.
6. origin / region / producer   Explanation only.
```

**Lines 4 and 5 are display, not authority.** `generic-v1` moves a decision on
density and moisture only (§3), so a coffee that reached the shortlist *only*
by sharing a process cannot go on to change the plan through the history
correction either. Being interesting to look at and being allowed to vote are
different privileges — see §4.

**And line 3 is not one privilege but two.** Density decides charge and moisture
decides early energy, so a lot earns a vote on each axis separately, judged on
the measurement that axis reads. §4 states the rule.

### 2.1 The same-lot branch — controlled iteration, not averaging

Technical validity and cup preference are independent here. A roast remains
visible as narrative same-lot history regardless of technical eligibility.
Copyability requires the existing mechanically reconstructable execution facts
and may also carry an explicit technical review result; a target miss alone is
not a technical defect. An unapproved defect criterion is recorded for review,
not invented in this selector.

This branch is the one that makes the system get better at a specific coffee.
**It must change the plan.** But it changes it by copying one roast, never by
averaging several.

**Averaging same-lot history into a new recipe is forbidden.** Three roasts of
a lot are three experiments, not a distribution; their mean is a profile nobody
ran. Copying one real roast preserves a curve that actually happened.

#### The branch, stated exactly

Three earlier statements in this document disagreed: *"roast #2 copies the
previous valid roast plus one accepted change"*, *"history with no approved or
reference roast must not silently fall back to the generic line"*, and
*"history with nothing approved → plan on the line"*. The first describes
controlled iteration before anything has been cupped; the third contradicts the
second outright. This is the single definition. **It replaces all three.**

`APPROVED` and `REFERENCE` are different claims and stay so:

- **APPROVED** — *this was a good roast.* Several can be true at once.
- **REFERENCE** — *this is the one future plans start from.* At most one.

Evaluated in order; the first match wins:

| # | Condition | Basis for the new plan |
|---|---|---|
| 1 | An explicit `isReference` roast exists | Copy **its executed sequence** — even if other roasts are approved |
| 2 | No reference, **exactly one** approved roast | Copy **that roast's executed sequence** |
| 3 | No reference, **several** approved roasts | **None — require a choice.** |
| 4 | No approved and no reference, but a **mechanically valid previous roast** carrying an **explicitly accepted** advisor suggestion or manual change | Copy **that roast's executed sequence**, plus that one accepted change |
| 5 | History exists, nothing above matches | **None — require an explicit choice or adjustment.** |

**Branch 4 is controlled iteration before cupping**, and it is the reason
branches 3 and 5 do not swallow the whole no-reference case. Roast #2 of a lot
normally lands here: roast #1 ran, the roaster accepted one change, and the
next roast is roast #1's executed sequence plus that change. Nothing has been
cupped yet and nothing needs to have been.

**A roast is *mechanically valid* when all of these hold:**

- it has a plan with a resolved control sequence;
- it was not abandoned — it reached drop;
- its `corrections` are `[]` or `[...]`, **never `null`** — `null` means nobody
  recorded whether it ran clean, and an unknown deviation history cannot be
  materialised into a sequence;
- every correction it carries is deterministically applicable by `stepId` —
  no `OTHER`, no correction naming a step or channel the sequence no longer has.

Failing any of these does not hide the roast. It is shown, with the reason it
cannot be built on.

**Branches 3 and 5 produce no plan basis, and that is the point.** What they
must not do, in either case:

- **Never silently promote an unjudged roast to reference.** The roaster
  decides what is worth building on; recency and score are not that decision.
- **Never silently behave as though the coffee had never been roasted.** Falling
  back to `generic-v1` here would answer a question about *this lot* with a
  rule that has never seen it, while the lot's own roasts sit unread on the
  screen.

So they stop and ask, offering exactly two explicit actions:

1. **build on one of these roasts** — the roaster names it, and it is copied
   like branch 1 or 2; or
2. **start fresh from the profile** — the roaster says so, and *then*
   `generic-v1` runs, labelled as the deliberate choice it was.

Either is a recorded action with a name on it. Neither happens by default.

| Outcome | What the roaster sees |
|---|---|
| 1 · Reference | *"Copied from batch 10 · your reference for this lot"* |
| 2 · One approved | *"Copied from batch 08 · your only roast of this lot marked worth repeating"* |
| 3 · Several approved | *"3 roasts of this lot marked worth repeating — choose which one to build on"* |
| 4 · Accepted change | *"Copied from batch 12 · your last roast of this lot, plus the change you accepted: development +10 s"* |
| 5 · Nothing suitable | *"4 previous roasts of this lot at 800 g. None is marked worth repeating and none carries an accepted change — choose one to build on, or start fresh from the 800 g profile."* |

#### Copy what the roast DID, not what it planned

A reference roast has two parts: the plan it started from, and the corrections
made while it ran. **The thing that worked is the combination.**

```
  old RoastPlan.controlSteps  +  that roast's corrections
                              =  the executed sequence
```

The new plan is materialised from the **executed** sequence. Copying only the
old plan would discard the very adjustment that made the roast worth repeating.

Worked example, on the M10's `heater` channel:

| | |
|---|---|
| Old plan | step `s9` *Approaching FC* at `7:40`, `heater → 40` |
| What happened | `STEP_TIMING_CHANGE { stepId: "s9", deltaSeconds: +20 }` |
| Executed | step `s9` at `8:00`, `heater → 40` |
| **New plan** | **step `s9` at `8:00`** |

The new roast starts with no corrections — its plan already contains what
worked. A correction is a deviation from a plan, and this is now the plan.

`STEP_TIMING_CHANGE`, `CHANNEL_SETPOINT_CHANGE` and `DROP_TIMING_CHANGE`
materialise this way **on any machine and any channel**, because each names a
`stepId` and, where relevant, a `channelId`. Nothing here knows what "heat" is.

**A correction of kind `OTHER`, or one naming a step or channel the sequence no
longer has, does not materialise.** Show it and ask the roaster to confirm —
guessing what an unstructured note meant would fabricate a sequence nobody ran,
which is the failure this whole document exists to prevent.

**Arrival date is context only.** It is not reliable crop age — it records when
the lot arrived here, not when it was harvested or how it was stored since. It
may appear in the explanation. It never selects or orders anything.

**Origin is never a recipe key.** "Ethiopia" must not imply a charge
temperature. Origin, region and producer break ties between otherwise
comparable coffees and give the explanation something human to say.

### 2.2 A shortlist, not a ranking

Two drafts have now failed here, in opposite directions.

The first gated on tiers — *close* (±25 g/L, ±0.8 pp, same process) and *loose*
(±50 g/L, ±1.5 pp). **All four thresholds are deleted**; they were authored
guesses and §4 shows the close tier never fired once across ten pairs.

The second replaced them with `RANK_BY: ["density", "moisture", …]`, which is
**not a definition**. It does not say whether 5 g/L apart and 1.0 pp apart is
nearer than 30 g/L apart and 0.1 pp apart. Any answer requires weighting
density against moisture, and no evidence supports any particular weight.
Choosing one silently would smuggle an authored constant into a scoring
function, where it is even harder to see than in a table.

**So there is no total ordering and no score.** Instead, build a shortlist by
asking several separate, individually meaningful questions:

| Question | Selects | Ties |
|---|---|---|
| `NEAREST_DENSITY` | **One** coffee, smallest absolute density difference | Most recent roast date |
| `NEAREST_MOISTURE` | **One** coffee, smallest absolute moisture difference | Most recent roast date |
| `SAME_BASE_PROCESS` | Up to `SHORTLIST_PROCESS_LIMIT` coffees sharing the base process, **preferring reference and approved roasts**, then most recent | — |
| `SHARED_PROCESSING_TRAITS` | Same rule, over coffees sharing **at least one explicitly recorded trait type**. Two empty lists share nothing | — |

`SHARED_PROCESSING_TRAITS` replaces the old `SAME_FERMENTATION` question. The
old name implied one fermentation value per lot, which the trait list replaced;
and it needed a special case for "unspecified on both sides", which now falls
out of the rule — an empty list has no trait in common with anything, including
another empty list.

**The first two questions are the *physical* ones.** They compare measured
quantities. The last two compare labels a human typed. §4 uses that distinction:
only the physical questions grant a vote.

Then **deduplicate the coffee while keeping every reason.** An entry carries
`reasons: ShortlistReason[]`, so a coffee answering three questions reads
*"nearest by density · nearest by moisture · also washed"* rather than losing
two of the three. Discarding all but the first reason would throw away exactly
the information that makes the panel worth reading.

Display the **actual differences** for every entry.

**The process questions are examples from the same family, not claims of
physical closeness.** `SAME_BASE_PROCESS` does not assert that a washed coffee
900 g/L away is comparable; it says *"here is another washed coffee at this
line, and here is how far away it is."*

Each entry can then say exactly why it is present: *"nearest by density"*,
*"nearest by moisture"*, *"another wet-hulled coffee at this line"*. Every one
is a claim the app can defend. "Closest coffee" is not.

`SHORTLIST_PROCESS_LIMIT` is **UI display policy, not roasting science** — how
many rows fit before the panel stops being readable. Set it to 3 and document
it as such. It is not a statement that a fourth same-process coffee is
incomparable.

**The UI is called "Relevant coffees at this batch size"** — never "most
similar", "closest match" or anything implying an established metric.

Rules that survive from the previous draft:

- **No hidden score.** Real quantities only — *"36 g/L denser, 0.2 pp drier,
  also washed"*.
- **No comparability cutoff.** A short list is a display limit, not a claim
  that everything else is incomparable.
- A distant coffee is still information if the reader can see it is distant.

**If a single total ordering is ever wanted**, the exact deterministic rule must
be written into this document first, with an argument for why it introduces no
unsupported weighting. Until then, `rankNeighbours()` is not to be built.

---

## 3. The green-property first-roast rule (v1)

A brand-new coffee does **not** get the STANDARD profile plan. The green
information we hold picks both biases.

> **Authored coffee-heuristic policy, not validated physics.** Every band edge below
> is chosen. The v1 rules are deliberately conservative: only the two
> measurements we actually trust drive a decision automatically.

This section describes the live `generic-v1` coffee policy. It consumes the
persisted batch-specific profile and never mutates it. It is separate from the
M10-specific `m10-batch-prior-v1` profile initialiser. No numeric batch-size
rule is approved by this revision.

### v1 is deliberately narrow

| Input | v1 role |
|---|---|
| **Density** | may influence **charge bias** |
| **Moisture** | may influence **early-energy bias** |
| Bean size / morphology | recorded when typed; candidate `generic-v2` input only after an explicit authored rule |
| Base process | recorded; **context only in `generic-v1`** |
| Processing traits | recorded; **context only in `generic-v1`** |
| Variety | recorded as context/similarity; no variety-specific thermal constants |
| Origin / producer | context only |
| Missing values | contribute nothing — never treated as mid-band |

An earlier draft had process stepping charge down with the rationale *"a
natural's sugars scorch easily"*. **That is removed.** It is plausible roasting
folklore, it was stated as though it were an established machine rule, and
nothing in this system has earned it. Naturals and honeys still surface, as a
neutral context line the roaster may act on; they no longer move a number by
themselves.

The wording matters as much as the arithmetic. *"Natural — watch for
scorching"* is the same unearned claim, merely demoted to advice — it still
tells the roaster the app knows something it does not. The line reads
**"Natural process — shown as context; no automatic adjustment in
`generic-v1`."** It states what was recorded and what the app did with it, and
stops there.

If a process modifier is ever reinstated it must be labelled individually as an
authored hypothesis, carry its own version, and be evaluable against outcomes.

### The bands

Coffee-heuristic policy. Placed near the middle of the common specialty range
(roughly 650–900 g/L, 9–12.5%) and **explicitly replaceable from observed
data** — they are the first thing real roasts should overturn.

| Property | Low | Mid | High |
|---|---|---|---|
| Density | < 750 g/L | 750–820 g/L | > 820 g/L |
| Moisture | < 10.0% | 10.0–11.0% | > 11.0% |

**These are not scientifically established.** They are a starting partition
chosen so the app can decide at all.

### The table

Both decisions start at `STANDARD`, take at most one step either way, and every
row is displayed — **including rows contributing nothing**.

**Charge bias:** density High `+1` · Low `−1` · Mid `0` · not recorded `0`
**Early-energy bias:** moisture High `+1` · Low `−1` · Mid `0` · not recorded `0`

Clamp to −1…+1 → `GENTLER` / `STANDARD` / `STRONGER`.

Not a hidden score: the sum is a sum of displayed rows, each worth exactly one
step or nothing, and the clamp is stated.

### One versioned policy, not a set of loose helpers

`generic-v1` is packaged as a single object carrying its id, its version, its
bands, its two choosers **and its voting policy**:

```ts
GENERIC_V1 = {
  id: "generic-v1", version: "1.0.0",
  densityBand, moistureBand, choose,
  votingPolicy: {
    reasons: ["NEAREST_DENSITY", "NEAREST_MOISTURE"],
    charge:      { measurement: "densityGramsPerLitre", band: densityBand, eligible },
    earlyEnergy: { measurement: "moisturePct",          band: moistureBand, eligible },
  },
}
```

**The history correction depends on the SELECTED heuristic's policy**, never on
these bands imported directly. Importing them would quietly turn
history-correction logic into *history correction that assumes `generic-v1`*,
and the day a second family exists it would inherit rules nobody chose for it.
The `eligible` functions hold the same `densityBand` reference the bias decision
used — not a copy — so replacing the bands replaces both in one edit.

### Storing enough to judge the rule later

Every decision records the features used, the features present but ignored, the
rows and their steps, and the version — so a future review can ask *"did the
density rule actually predict good roasts?"* rather than guessing. See
`machine-model.md` §6.

**`featuresIgnored` keeps the VALUE, not just the field name.** A lot recording
water activity `0.54` that v1 does not understand stores
`{ name: "waterActivity", value: 0.54 }`. Deciding later whether v2 should read
it needs the numbers; knowing only that the field existed is nearly useless, and
the roasts that recorded it are the entire evidence base for that decision.

**A row says which of two very different STANDARDs it is.** *Mid band* and *not
recorded* produce the same bias and are not the same reasoning:

| Density | Row reads | Bias | In `featuresUsed`? |
|---|---|---|---|
| 800 g/L | `800 g/L · mid band` | `STANDARD` | yes |
| not recorded | `not recorded` | `STANDARD` | **no** |

A review that cannot tell those apart cannot judge the rule — the first is the
rule working, the second is the rule having nothing to work on. And an absent
measurement is never given a band: `densityBand(null)` is `null`, not `MID`.

---

## 4. History correction — one vote per lot

An approval/reference flag is a preference decision, not proof of technical
validity. History correction therefore accepts technical-eligibility context as
a separate input. This revision does not invent a new automatic defect cutoff:
unknown or explicitly observed concerns remain visible and require review for
uses that demand technical validity. They do not overwrite the roast's
descriptive sensory record.

After the green-only choice, look at what worked on **this exact
`MachineBatchProfile`**.

### Only a physically selected lot may vote

**Appearing on the shortlist and being allowed to change the plan are separate
privileges.** `generic-v1` moves a decision on density and moisture alone (§3).
A coffee that reached the shortlist only because a human typed the same process
word has contributed no measurement, and letting it correct a
density-and-moisture decision would smuggle in through the back door exactly
the process rule §3 refused to admit through the front.

> **For `generic-v1`, a lot is eligible to vote only if its shortlist reasons
> include `NEAREST_DENSITY`, `NEAREST_MOISTURE`, or both.**

`SAME_BASE_PROCESS` and `SHARED_PROCESSING_TRAITS` **never grant a vote in
`generic-v1`.** They remain on the entry, displayed, alongside any physical
reason it also has. A future heuristic family that genuinely reads process may
declare a different eligibility set; the set belongs to the heuristic, which is
why it is versioned.

### Eligibility is decided per axis, on the input that axis actually reads

Being physically selected is necessary and **not sufficient**. `generic-v1`
says exactly which measurement drives which decision:

```
  density   →  chargeBias
  moisture  →  earlyEnergyBias
```

So a lot that is on the shortlist because it is the nearest by **moisture**
has, so far, demonstrated nothing about **charge**. Letting it correct charge
would recombine the two axes that §3 deliberately separated — and it would do
so invisibly, under cover of "well, moisture is a real measurement".

There is a second problem the first rule did not solve. **"Nearest" is not
"near".** In a sparse database the nearest coffee by density may be 200 g/L
away, and it is still the nearest. Something has to say how far is too far.

**Both problems are solved by the bands `generic-v1` already has**, and no new
number is introduced to do it:

| Property | Low | Mid | High |
|---|---|---|---|
| Density | < 750 g/L | 750–820 g/L | > 820 g/L |
| Moisture | < 10.0% | 10.0–11.0% | > 11.0% |

> **Charge vote.** The candidate was selected by a physical question **and** its
> recorded density falls in the **same density band** as the target.
>
> **Early-energy vote.** The candidate was selected by a physical question
> **and** its recorded moisture falls in the **same moisture band** as the
> target.

Reusing the bands is the point. They are the boundary the heuristic already
uses to decide that two coffees warrant the same treatment; a lot outside the
target's band is one `generic-v1` would have given a *different* bias in the
first place, so its result is not evidence about this one. And because the
bands are the rule's own, replacing them later replaces the relevance boundary
in the same edit — the two cannot drift apart.

**A missing measurement is not a band.** A lot with no recorded density has no
density band and cannot vote on charge, however near it is on moisture. Only
explicit information contributes.

**A lot may therefore vote on charge only, on early energy only, on both, or on
neither**, depending entirely on its own measurements. The four outcomes are
all ordinary.

**Each vote records the axis eligibility that allowed it**, not just the
shortlist reasons — because the question that put a lot on the screen need not
be the one that let it vote (Example B2). `machine-model.md` §6 `LotVote`
carries the measurement, both values, the shared band and the heuristic version
that judged them, so the record still reads correctly after the bands move.

**The record is not a cache.** Once a plan is saved, its votes are never
recomputed on read. Rerunning the correction later would make an old plan
describe a decision nobody made — from today's green measurements, today's
reference roast and today's rule. A lot re-measured at 830 g/L, a reference
moved from batch 08 to batch 12, a heuristic bumped to `1.1.0`: all three change
what a **new** plan cites, and none of them touches an old one.

### Both permissions, or neither

The two gates are independently load-bearing, and dropping either reopens
something the other was closing:

| Dropped | What comes back |
|---|---|
| Physical admission | Process decides **who is in the electorate** — the same backdoor, one door along |
| Band eligibility | A lot nearest by moisture corrects **charge**, recombining the axes §3 separated |

The counterexample that matters: a coffee listed only as *another washed coffee*
whose density happens to sit in the target's band. `eligible()` alone returns
**true** for it. It must still not vote, and only the admission gate says so.

> **This is `generic-v1` product policy, not scientific proof.** The band edges
> are authored (§3) and so is the decision to reuse them as the relevance
> boundary. A future heuristic version may replace both from accumulated roast
> evidence — which is the whole reason every decision records its version and
> its inputs.

**A consequence worth stating plainly.** `NEAREST_DENSITY` selects exactly one
coffee and `NEAREST_MOISTURE` selects exactly one. So **at most two lots are
ever physically selected**, and each axis then keeps only those in its own
band — often leaving one, or none. Automatic correction is uncommon by
construction. That is the intended trade: a correction that fires rarely and is
always explainable in one sentence, rather than one that fires often on reasons
nobody can defend.

### One lot, one vote

**Two roasts of one coffee are not two confirmations.** They are one coffee
roasted twice, and counting them separately would let a single lot outvote the
rule on its own. Deduplicate by `greenLotId` **before** counting; a lot winning
both physical questions is still one vote.

Select **one representative per eligible lot**:

1. that lot's explicit **reference** roast, if it has one;
2. otherwise its **single approved** roast, if there is exactly one;
3. several approved and no reference → **ambiguous; that lot does not vote**;
4. rejected and unjudged roasts never vote.

A coffee selected by several shortlist questions still casts **one** vote.

### What the vote actually reads

> **A vote is that plan's stored `finalChargeBias` / `finalEarlyEnergyBias`.
> Nothing else.**

Both are recorded on the representative roast's `RoastPlanDecisionRecord`
(`machine-model.md` §6). The vote is read straight out of that field.

**A bias is never inferred backwards from a number.** Seeing `211 °C` and
concluding *"that must have been `STANDARD`"* requires knowing which profile
revision was in force, which sensor the target read, and that nobody had
adjusted the value by hand — and it silently produces a confident answer when
any of those is false. The plan recorded the decision at the time it was made.
That record is the only source.

**A roast whose plan has no stored bias cannot vote.** This is the honest
outcome for roasts predating the decision record, for roasts imported without
one, and for roasts whose plan was assembled by copying a reference rather than
by running the rule. They still appear on the shortlist and still show what they
did. They contribute no vote, and the panel says why.

### The agreement rule

Applied **separately to each axis**, over that axis's own eligible set.

> **Product policy, not statistical proof.** At least **two distinct
> `greenLotId`s** eligible **for that bias**, each with an unambiguous
> representative carrying a **stored** value for **that bias**, **unanimous**,
> and differing from the green-rule choice. Then the app adopts it.

Anything else leaves the green choice standing for that axis — fewer than two
eligible lots, any disagreement, an ambiguous lot, or a representative with no
recorded bias.

Charge and early energy are evaluated **independently**, over **different
eligible sets**, and may reach different answers. History may correct one and
leave the other, or correct neither.

Candidates come from the §2.2 shortlist, filtered first to entries carrying a
physical reason, then to reference/approved roasts, then reduced to one
representative per lot.

### What it looks like

> **Starting charge: STANDARD · 211 °C**
> Green-property rule suggested STRONGER.
> Two of your 800 g lots in the same density band both planned STANDARD —
> Ethiopia Sidama (nearest by density, batch 14, reference) and Rwanda
> Nyamasheke (nearest by moisture, batch 17, approved).
> Using STANDARD for this first roast.

Mixed:

> **Starting charge: STRONGER · 213 °C**
> Green-property rule suggested STRONGER.
> Your two charge-eligible lots disagree — Ethiopia Sidama planned STANDARD,
> Rwanda Nyamasheke planned STRONGER. No history correction applied.

Not eligible at all:

> **Starting charge: STRONGER · 213 °C**
> Green-property rule suggested STRONGER — dense at 845 g/L.
> Guatemala Huehue is your nearest lot by moisture, but its density is 806 g/L —
> a different band from this coffee's 845, so its charge result is a result for
> a different kind of coffee. No history correction applied.

No correction ever applies without naming the lots and roasts that caused it,
and **the reason each was allowed to vote on that axis.** "Two lots agreed" is
not an explanation until the reader can see which measurement made each of them
comparable *for the decision being made*.

---

## 4a. The order, end to end

```
M10 + selected profile.nominalBatchSizeG
    ↓ m10-batch-prior-v1           initialise and persist profile once
persisted MachineBatchProfile + GreenCoffeeFeatures
    ↓ generic-v1/v2                coffee biases; profile remains unchanged
    ↓ same-profile history          one vote per lot, may correct either bias
    ↓ cup-goal adjustment           later-roast intentions only
    → immutable resolved profile/plan snapshot
```

**Same-lot history outranks all of it.** Once this coffee has a usable roast on
this profile, §2.1 applies: the reference wins, its executed sequence is copied,
one accepted change applied. **The green rule is not re-run.**

---

## 4c. Automatic evidence vs. a manual starting analogy

Everything above is **automatic evidence**: the app reached a conclusion from
records it holds, and it can state the rule it applied. This section is about
the one thing the app is allowed to do that is *not* that — carry a decision a
person made for reasons the app cannot check.

> **An intentional guess is allowed. A guess presented as evidence is not.**

### The situation

A new Green Lot, process `Red Honey`. Nothing in the log has ever carried that
label. The operator has roasted a shelf of Honeys and believes one of them is a
fair place to start.

The app must let them say so. It must not agree with them, because it has no
basis to.

### There is no process taxonomy, and there will not be one

The app does not know that Red Honey and Honey are related. There is no
`processFamily`, no `Red Honey → Honey` mapping, no `process.includes("Honey")`,
no classifier, and no process-specific charge offset anywhere in the planner.
The Green Lot's label is stored and displayed exactly as it was entered:

```
Honey · Red Honey · Black Honey · Yellow Honey · Anaerobic Honey
```

are five labels, and the app treats them as five labels.

The one comparison it does make is **identity of the label**, not similarity of
meaning: `sameProcessLabel` trims and case-folds, so `red honey` and `Red Honey`
are the same label, and `Red Honey` and `Honey` are not. That comparison
supports exactly two things — saying "you have not roasted this process before"
truthfully, and displaying `Same exact process` as a fact on a candidate. **It
is never a ranking signal** (§4c ordering below).

### When the choice is offered

Only on the cold-start path — the branch where the planner was going to answer
from the batch profile and the green rule because this coffee has nothing of its
own to say on this profile. Every branch in §2.1 outranks it. Concretely,
`startingPoint.offerable` is true only for `GREEN_RULE_ONLY` and
`GREEN_RULE_WITH_HISTORY`.

**The automatic cold start remains the default.** The plan is already resolved
and on screen when the offer appears; `Start fresh` re-resolves exactly what was
already there. Nobody is ever required to borrow a roast.

### What the app says, precisely

Three different facts, three different sentences, and the app never widens one
into another:

| What is true | What it says |
|---|---|
| No lot with this exact label has ever been roasted | **New process** · *Red Honey — you haven't roasted this process before.* |
| The label has been roasted, but not on this batch profile | *No usable history for this batch profile.* |
| Neither of the above; this coffee is simply new here | *No established history for this coffee.* |

Cross-profile history is real history. Saying "you have never roasted this
process" when the truth is "you have, at a different batch size" would tell an
operator they have nothing when they have plenty.

### Which roasts may be borrowed

A roast does not become a numeric starting point by existing. It must have:

- **the same `MachineBatchProfile.id`** — checked in the candidate list, again
  when the choice is submitted, and again by the resolver;
- an **allowed source classification** — not `DEMO_FIXTURE`, not
  `GENERATED_EXAMPLE`, not `UNVERIFIED_HISTORICAL`
  (`sourceEligibilityForNumericBasis`, the same set machine calibration uses);
- a **mechanically usable sequence** — `copyUsability`, the same function the
  same-lot copy branch uses, so there is one definition of "can be turned into a
  plan" rather than two that drift;
- a technical assessment that is not `EXCLUDED`
  (`technicalEligibilityFor("SAME_LOT_COPY", …)`). `NEEDS_REVIEW` stays
  selectable and is shown — "nobody has assessed this" is a fact for the
  operator to weigh, not a verdict.

**Executed or planned, stated either way.** Where corrections were recorded, the
borrowed sequence is the executed one and says so. Where they were not, it is
the accepted plan and is labelled `Planned sequence · corrections not recorded`.
The app never calls a sequence executed when it does not know what was executed.

Roasts on other batch profiles still appear in the list — an operator hunting
for a specific roast should find it — marked `Different batch profile · context
only`, with no action attached. **There is no "but the user explicitly chose it"
path across the profile boundary. No scaling, no interpolation, no
nearest-size arithmetic.**

### Ordering: deterministic, and never a score

There is no similarity score, no "87% similar", and no "most similar coffee".
The order is a fixed sequence of separately-stateable facts:

1. selectable (same-profile) before context-only
2. reference roasts
3. approved roasts
4. closest available density
5. closest available moisture
6. recency, as a weak tiebreak
7. roast id, so the same log always produces the same list

**Missing measurements abstain.** A coffee with no recorded density has not
answered the density question; it does not answer it "averagely". It sorts last
on that axis and carries no density fact — the same rule §2.2's
`NEAREST_DENSITY` follows, for the same reason: a zero difference would read as
"identical", which is the strongest claim of all.

**Process labels never move a row.** A candidate sharing the exact label shows
`Same exact process` as a fact and stays wherever density and moisture put it.

### What the plan composes

The source roast supplies **the sequence and the charge**. Everything else is
this coffee's:

```
borrowed sequence + borrowed charge     ← the human's choice
    ↓ cup-goal adjustment                THIS coffee's selected goal
    ↓ semantic cue resolution            THIS profile's anchors
    ↓ machine validation                 the COMPOSED result, today's machine
    → immutable accepted snapshot        THIS profile's revision
```

Nothing about the source coffee is inherited: not its density, not its moisture,
not its cup goal, not its Green Lot identity, and not its approval. None of it
is even present in `BorrowedStartingPoint`, so there is nothing to leak. The
current coffee's measurements remain the current coffee's facts.

The early-energy and charge biases are **absent**, not defaulted: a borrowed
sequence is already the result of somebody's early-energy decision, and patching
a second one onto it would be arithmetic performed on another roast. That also
means a borrowed plan records no final bias, and therefore **casts no vote** in
a later coffee's history correction (§4).

### What is recorded, and what is not

The accepted plan carries an immutable `startingPoint.chosen` snapshot: the
source roast id, batch, date, lot id, **lot name and process label as they read
at that moment**, its `MachineBatchProfile.id` and revision, its cup goal, its
source classification, whether the sequence was executed or planned, and
`chosenManually: true`. Renaming the source lot or withdrawing its approval
later cannot rewrite what a historical plan says it was built on.

It records exactly one claim: **the operator intentionally chose this roast as
the starting hypothesis.** It does not record, and cannot be made to record,
that two processes are equivalent.

It is also kept out of `sameLotPlanBasis` **by name**, not by accident. That
field is what the UI renders as *"Copied from Roast 14"* and *"Based on Roast
14"* — both claims about this lot's own history — and a borrowed roast must
never populate it. The always-visible line for a borrowed plan reads
`BORROWED · Starting guess from Roast 14 · Ethiopia Worka · chosen manually`.

**No learning happens.** Choosing Honey Roast 14 for Red Honey Roast 1 updates
no heuristic, no calibration, no taxonomy, no generic rule, no similarity weight
and no future recommendation. There is no durable `Red Honey → Honey` anywhere
to update.

### It disappears behind real evidence

The manual analogy is a cold-start hypothesis and nothing more. Once the new
coffee has its own usable roast on this profile, §2.1 applies unchanged: an
approved reference is copied through `COPIED_FROM_REFERENCE`, `offerable`
becomes false, and a request to keep borrowing is **refused** rather than
silently ignored — so the borrowed context ends visibly rather than lingering as
a preference nobody can see.

### Wire surface

- `GET /api/plans/starting-points?machineBatchProfileId=…&greenLotId=…` — the
  candidate list. A read, kept out of the accepted plan snapshot because it is
  current state and changes as roasts are logged and cupped.
- `POST /api/plans/resolve` with `action: { kind: "USE_STARTING_POINT", roastId }`.
  **The client sends an id, never a roast.** The server loads the record and
  re-checks every rule above. Client choice is a request, not authority.

Both paths — local Node/SQLite and the Cloudflare Worker/D1 — read the source
classification from `empirical_roasts`, which is the record an attestation
updates. There is no cloud-only or local-only planning behaviour, and no
migration was needed: the accepted plan snapshot already stores the whole
resolve response as JSON.

---

## 4b. Worked examples A–D

> Decision logic is real, computed from the §3 table. Lot values are
> illustrative. M10 800 g profile, charge `GENTLER 209 / STANDARD 211 /
> STRONGER 213` at `beadProbe`, all `STARTING_GUESS`.

### A · Unknown dense, high-moisture coffee. No history

**Green:** 845 g/L · 11.4% · `WASHED` · no traits recorded

| | Row | Step |
|---|---|---|
| Charge | Dense at 845 g/L | **+1** |
| Charge | Density recorded, process shown as context only | — |
| Early energy | High moisture at 11.4% | **+1** |

**Initial:** charge `STRONGER` · early energy `STRONGER`
**Relevant lots at this profile:** none
**History correction:** none available
**Final:** charge `STRONGER` · early energy `STRONGER`

> **Why this plan**
> Kaleido M10 · 800 g profile · heuristic `generic-v1`
> **Charge: STRONGER → 213 °C** (bead probe) — dense at 845 g/L
> **Early energy: STRONGER** — high moisture at 11.4%
> Washed · no processing traits recorded — shown as context, no automatic effect
> Ignored by v1: none present
> No relevant lots on this profile yet
> Cup goal Omni: development 1:15–1:30, ΔBT +0 — shapes the later roast only
> *First-roast rule v1 · starting guesses · not yet confirmed for this lot*

### B · Physically selected, and still not eligible

Same target as A: **845 g/L · 11.4% · `WASHED` · no traits recorded.**
Target bands: density **HIGH** (> 820), moisture **HIGH** (> 11.0).

| Lot | Green | Bands | Why on the shortlist | Representative | Charge vote | Early-energy vote |
|---|---|---|---|---|---|---|
| Colombia El Paraiso | 876 g/L · 10.2% | density **HIGH** · moisture MID | **nearest by density** (31 g/L denser) | batch 08 · **reference** | **eligible** | not eligible — MID moisture |
| Guatemala Huehue | 806 g/L · 11.2% | density MID · moisture **HIGH** | **nearest by moisture** (0.2 pp drier) · also washed | batch 04 · approved (only one) | not eligible — MID density | **eligible** |
| Kenya Kiambu AA | 700 g/L · 9.5% | density LOW · moisture LOW | another washed coffee at this profile | batch 10 · reference | not eligible — process only | not eligible — process only |

**Charge: one eligible lot. Early energy: one eligible lot. Neither corrects.**

This is the expected outcome, not a failure. Colombia is the nearest coffee by
density and shares the target's density band, so it has something to say about
**charge** — but its moisture sits a whole band away, so its early-energy result
is a result for a different kind of coffee. Guatemala is the mirror image. Each
axis ends up with a single voice, and one voice is not agreement.

Kenya is the other lesson. It has a reference roast and is unambiguous, and it
is on the list only because a human typed *"Washed"* on both lots. That is not a
measurement, so it votes on nothing regardless of its bands.

> **Charge: STRONGER → 213 °C**
> Green-property rule suggested STRONGER — dense at 845 g/L.
> Colombia El Paraiso is your nearest lot by density and shares its density band,
> but one lot is not agreement. No history correction applied.
> **Early energy: STRONGER**
> Guatemala Huehue is your nearest by moisture and shares its moisture band —
> again only one. No history correction applied.
> Kenya Kiambu AA is listed as another washed coffee — no measured basis, no vote.

**What a single combined vote would have done here.** It would have counted
Colombia and Guatemala as two agreeing lots and moved charge to STANDARD — on
the strength of one coffee that has never demonstrated anything about charge.

### B2 · When a correction actually fires

Same target, a different history. Two lots that both sit in the target's
**density** band, both physically selected:

| Lot | Green | Bands | Why on the shortlist | Representative | `finalChargeBias` |
|---|---|---|---|---|---|
| Ethiopia Sidama | 858 g/L · 11.9% | density **HIGH** · moisture **HIGH** | **nearest by density** (13 g/L denser) | batch 14 · **reference** | `STANDARD` |
| Rwanda Nyamasheke | 825 g/L · 11.5% | density **HIGH** · moisture **HIGH** | **nearest by moisture** (0.1 pp wetter) | batch 17 · approved (only one) | `STANDARD` |

Two distinct lots, both charge-eligible, unanimous, differing from the rule →
**adopt**.

> **Charge: STANDARD → 211 °C**
> Green-property rule suggested STRONGER — dense at 845 g/L.
> Two of your 800 g lots in the same density band both planned STANDARD:
> Ethiopia Sidama (nearest by density, batch 14, reference) and Rwanda
> Nyamasheke (nearest by moisture, batch 17, approved).
> **Early energy: STRONGER** — both lots are early-energy-eligible too, and both
> planned STRONGER, which is what the rule already chose. Nothing to correct.

Note that Rwanda reached the shortlist on **moisture** and voted on **charge**.
That is correct: eligibility asks whether its *density* is comparable, and it
is. What earns the vote is the measurement the axis reads, not the question that
put the lot on the screen.

Both votes were read from each plan's stored `finalChargeBias`. Neither was
worked out from the 211 °C those roasts charged at.

### C · Same coffee, relevant lots disagree

Same target and bands as B2 — both these lots clear the charge gate.

| Lot | Green | Density band | Why on the shortlist | Representative | `finalChargeBias` |
|---|---|---|---|---|---|
| Ethiopia Sidama | 858 g/L · 11.9% | **HIGH** — same as target | nearest by density | batch 14 · reference | `STANDARD` |
| Rwanda Nyamasheke | 825 g/L · 11.5% | **HIGH** — same as target | nearest by moisture | batch 17 · reference | `STRONGER` |

Two charge-eligible lots, not unanimous → **no correction**.

> **Charge: STRONGER → 213 °C**
> Green-property rule suggested STRONGER — dense at 845 g/L.
> Your two charge-eligible lots disagree — Ethiopia Sidama planned STANDARD,
> Rwanda Nyamasheke planned STRONGER. No history correction applied.

Both are shown. Two comparable lots disagreeing is real information about an
ambiguous coffee; any tie-break here would be invented.

**B, B2 and C differ only in the history**, deliberately. Same coffee, same
bands, same shortlist questions — and no correction, a correction, and no
correction. What changes the outcome is which lots were comparable *for that
axis* and what their plans recorded, which is exactly what the explanation
names.

### D · Roast #2 of the same lot

The Example A lot has now been roasted once on this profile, cupped well and
marked `isReference`. The advisor's suggestion was accepted: *development +10 s*.

**The green rule does not run.** Not the bands, not the vote — none of it.

| | |
|---|---|
| Source | batch 21, this lot's reference at M10 · 800 g |
| Plan | that roast's **executed** sequence — its plan plus deterministic corrections materialised by `stepId` |
| Change | one accepted change: development +10 s |

> **Why this plan**
> Copied from batch 21 · your reference for this lot
> Plus one accepted change: lengthen development by 10 s
> Charge 213 °C — what batch 21 actually used
> Its timing change at step `s9` *Approaching FC* is already folded in: the
> heater step now sits at 8:00, not the 7:40 the old plan said
> New plan starts with no corrections of its own

### D2 · The same lot, before anything has been cupped

Branch 4, and the common case for roast #2. Batch 21 has run, nothing is
approved and nothing is a reference. The advisor proposed *charge 2 °C lower*
and the roaster **accepted** it.

> **Why this plan**
> Copied from batch 21 · your last roast of this lot
> Plus one accepted change: charge 2 °C lower → 211 °C
> Not yet cupped — this is your accepted adjustment, not a proven roast
> **The green rule did not run.** This lot has its own history.

Had the roaster accepted nothing, this would be **branch 5**: batch 21 shown,
no plan basis chosen, and two explicit buttons — *build on batch 21* or *start
fresh from the 800 g profile*. The app would not quietly run `generic-v1` and
present the result as though the lot were new.

---

## 5. Mechanism demonstration — on invented data

> **This shows the matcher runs. It is not evidence about coffee.**
> `src/test/seed.ts` is demo data ported from the design canvas. Every number
> below is fiction, included only to show the shape of the output and to test
> the matching logic against itself.

All fourteen seeded roasts are 600 g green, so there is one line and five lots.

| Lot | Density | Moisture | Free text | Base | `processingTraits[]` |
|---|---|---|---|---|---|
| Kenya Kiambu AA | 842 | 10.4 | Washed | `WASHED` | `[]` |
| Colombia El Paraiso | 781 | 11.2 | Anaerobic | `UNKNOWN_OTHER` | `[{ ANAEROBIC }]` |
| Ethiopia Guji Uraga | 724 | 10.9 | Natural | `NATURAL` | `[]` |
| Guatemala Huehue | 806 | 10.6 | Washed | `WASHED` | `[]` |
| Brazil Fazenda Rainha | 758 | 10.1 | Pulped natural | `HONEY_PULPED_NATURAL` | `[]` |

All ten pairs, with the deleted tiers shown for the record:

| Old tier | Pair | Δ density | Δ moisture | Same base |
|---|---|---|---|---|
| — | Kenya / Colombia | 61 | 0.8 | no |
| — | Kenya / Ethiopia | 118 | 0.5 | no |
| loose | Kenya / Guatemala | 36 | 0.2 | **yes** |
| — | Kenya / Brazil | 84 | 0.3 | no |
| — | Colombia / Ethiopia | 57 | 0.3 | no |
| loose | Colombia / Guatemala | 25 | 0.6 | no |
| loose | Colombia / Brazil | 23 | 1.1 | no |
| — | Ethiopia / Guatemala | 82 | 0.3 | no |
| loose | Ethiopia / Brazil | 34 | 0.8 | no |
| loose | Guatemala / Brazil | 48 | 0.5 | no |

**close = 0 · loose = 5 · no match = 5**

Two findings about the mechanism, which is why the tiers were deleted:

1. **The close tier never fires.** Even the only same-base pair — Kenya and
   Guatemala, both washed, 0.2 pp apart — fails on density at 36 g/L. Five lots
   across four base processes contain no close pair at all.
2. **The loose tier makes process-blind matches.** Colombia (anaerobic,
   unknown base) matched Guatemala (washed) and Brazil (pulped natural) on
   density and moisture alone, because loose ignored process by construction.

Under the shortlist, the same data behaves sensibly and says why. Planning a new
washed coffee at 842 g/L, 10.4%:

> **Relevant coffees at 600 g**
> Kenya Kiambu AA — nearest by density (0 g/L) and by moisture (0.0 pp), also washed
> Guatemala Huehue — another washed coffee at this line · 36 g/L lighter, 0.2 pp drier

Kenya sits at exactly 842 g/L and 10.4%, so it wins `NEAREST_DENSITY` **and**
`NEAREST_MOISTURE` and deduplicates to a single entry carrying both reasons.
Guatemala arrives on `SAME_BASE_PROCESS` — *another washed coffee*, not a claim
of physical closeness. `SHARED_PROCESSING_TRAITS` returns nothing: the target
records no traits, and an empty list shares nothing with anything.

Two entries, every reason defensible, no claim that either is "closest".

**And only one of them could ever vote.** Kenya carries both physical reasons;
Guatemala carries only `SAME_BASE_PROCESS`. One eligible lot is not two, so this
panel can inform the roaster but can never correct the green rule (§4). The
shortlist is doing its job — showing what exists — while the vote stays shut.

Kenya would also have to clear the band gate on each axis separately. It sits at
exactly the target's density and moisture here, so it clears both; a coffee
nearest by density but a band away on moisture would vote on charge and stay
silent on early energy.

Now the same panel for a target that does **not** collide — a new washed coffee
at 800 g/L, 10.9%:

> **Relevant coffees at 600 g**
> Guatemala Huehue — nearest by density (6 g/L lighter), also washed
> Ethiopia Guji Uraga — nearest by moisture (0.0 pp) · 76 g/L lighter, natural
> Kenya Kiambu AA — another washed coffee at this line · 42 g/L denser, 0.5 pp drier

Here the two nearest questions have **different winners**, which is exactly the
information a single ordering would have destroyed by collapsing them into one
sequence.

---

## 6. Why real-data validation still cannot be produced

The request was: for two or three concrete lots, show the target's properties,
the neighbours selected, **what those neighbours actually did** — charge,
starting heat, dry-end time and temperature, first crack, corrections, cup
result — and whether hindsight says an adjustment would have helped.

Not runnable today, for two independent reasons.

### 6.1 There is no real roast history in the repository

`src/test/seed.ts` is invented. Running the exercise on it and presenting the
result as guidance would repeat the exact failure this review has corrected
twice. §4 is labelled a mechanism demonstration for that reason.

### 6.2 Four of the requested columns have no field

| Requested | Field | Status |
|---|---|---|
| Density | `GreenLot.densityGramsPerLitre` | Exists |
| Moisture | `GreenLot.moisturePct` | Exists |
| Base process / fermentation | derived from `process` | Derivable, §1 |
| Arrival context | `GreenLot.arrivalDate` | Exists |
| Charge temperature | `Roast.chargeTempC` | Exists |
| Dry-end time | `Roast.dryEndSeconds` | Exists |
| First crack time / temp | `Roast.firstCrackSeconds` / `TempC` | Exists |
| Cup result, accepted / rejected | `Roast.cupping`, `cuppingVerdict` | Exists |
| **Starting heat** | — | **No field** |
| **Dry-end temperature** | — | **No field** |
| **Corrections** | — | **No field** |
| **Which batch line** | — | **No field.** `greenInGrams` is the scale reading |

### 6.3 The build order this forces

Those four are what plan Tasks 2, 6 and 7 add. The evidence needed to size any
future similarity adjustment requires the measurement work to land first:

```
  Phase 0 + B   add the fields         ← plannedBatchSizeG, dryEndTempC, corrections
       ↓
  roast          accumulate history     ← months, not hours
       ↓
  this exercise  run it on real data
       ↓
  future         size an adjustment, if the evidence supports one
```

**The v1 heuristic's narrowness is what makes this survivable.** Density and
moisture drive the two biases through authored bands that need no historical
evidence to state — and the shortlist plus lot-voting correction needs only
`machineBatchProfileId` and the bias each roast used, both of which the plan
records from day one. Nothing here waits on the missing measurement columns;
those gate the *review* of whether the bands were right, not the ability to
decide.

---

## 7. Batch-prior generation — revised 2026-08-27

The former decision to seed all six M10 profiles identically is superseded. It
correctly protected empirical evidence but incorrectly treated that protection
as a ban on using a profile's nominal batch size in an authored hypothesis.

The replacement rule is:

> **Cross-profile numeric evidence is forbidden; using the selected profile's
> `nominalBatchSizeG` to generate a labelled, versioned batch-prior hypothesis
> is allowed.**

`m10-batch-prior-v1` may independently author different machine/batch prior
state inside the durable profiles for 500, 600, 700, 800, 900 and 1000 g. It
does not author the roast-target compatibility leaves. Every generated numeric
leaf remains `STARTING_GUESS`, including charge ladders, setpoints, trigger
inputs, phase expectations and temperature anchors. The model ID/version,
machine snapshot, profile identity/revision, nominal size and each typed
authored value/reason are persisted with the generated profile.

It runs only to initialise/materialise an uninitialised M10 profile. Profile
reads and planning another coffee must return that durable state, never run the
prior again. Calibration subsequently owns changes. `plannedBatchSizeG` is not
a second size authority: today's configured-profile model uses only the
selected profile's `nominalBatchSizeG`. Arbitrary off-profile sizes require a
future explicit design.

Coffee-specific inputs are a separate responsibility. `generic-v1` consumes
the persisted profile, maps density to charge bias and moisture to early-energy
bias, and records process/traits as context only. It never mutates the profile.
A later `generic-v2` may add separately approved morphology/process rules;
variety, origin and producer remain context/similarity until separately earned.

This permission does **not** allow any of the following:

- fitting one profile from roast outcomes on another profile;
- interpolating a missing 800 g empirical value from 700 g and 900 g roasts;
- inferring the selected profile from `greenInGrams`;
- promoting a generated value to `MACHINE_DEFAULT`;
- giving the batch prior any density, moisture, morphology, process, variety,
  origin or producer input;
- letting a coffee heuristic mutate the persisted batch profile;
- inventing morphology, process or variety effects without an explicit
  coffee-heuristic rule.

Same-lot same-profile history bypasses the coffee heuristic entirely; it neither
reruns nor changes the already persisted batch prior. For a new lot, eligible
history correction still consults only the selected
`MachineBatchProfile.id`.

No numeric constant is approved here. The current equal-valued profiles are
legacy fixtures until the proposed `m10-batch-prior-v1` templates in
`docs/m10-batch-prior-v1.md` and their tests are reviewed; they are no longer
the required architecture.
