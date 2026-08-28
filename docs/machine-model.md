# Machines, batch profiles, and what may travel between them

**Written:** 2026-08-24 · **Revised:** 2026-08-27 for versioned batch priors
**Governing principle:** **Empirical machine numbers never cross profiles. A
labelled batch-prior hypothesis may use the selected profile's nominal batch
size. Coffee features never materialise or mutate a shared batch profile.**

Authoritative on machines, batch profiles, control channels, corrections and
the portability boundary. `docs/first-roast-selection.md` owns the coffee
heuristic; `docs/roasting-baseline.md` owns where every number came from.

---

## 0. What already exists — and one live bug

**The Machine entity already exists.** It is called `Roaster`, it is
first-class, `Roast.roaster` already links every roast to one, and the seed
already carries three: a Kaleido M10, a Kaleido M2 sample roaster, and a
**Probat P12 gas drum**. This refactor extends and renames it.

### The bug

**`observed-evidence.ts` does not know machines exist.** `EvidenceRoast` has no
machine field; `db.ts:612` builds candidates from `greenInGrams` and `cupGoal`
alone. So a **Probat P12 roast at 600 g pools with a Kaleido M10 roast at
600 g** and their probe readings average together. Invisible only because the
demo data never leaves the M10.

### A vocabulary collision

"Roaster" means two things here: the `Roaster` entity is the machine, while
`observed-evidence.ts` says "the roaster" throughout meaning *the person*.
Renaming the entity to `Machine` resolves an ambiguity that predates this work.

---

## 1. The Kaleido M10, as verified on the machine

**These values are machine-observed and override any published source.**

| Channel | Role | Unit | Increment | Min / Max |
|---|---|---|---|---|
| Heat | `ENERGY_INPUT` | percent | **5** | 0–100 |
| Airflow | `AIRFLOW` | percent | **5** | 0–100 |
| Drum | `AGITATION` | **RPM** | **10** | **not verified** |

Two corrections to earlier revisions of this document:

1. **Airflow increment is 5, not 10.** An earlier revision reported that seven
   values in the authored sequence (15, 25, 45, 55, 65, 75, 95) were
   unreachable. **That was wrong.** At a 5-step control every one is valid, and
   **no airflow value is to be changed** to satisfy the mistaken assumption.
2. **Drum is RPM, not percent.** The stored `80` is 80 RPM.

**Drum min and max are not recorded here**, because they have not been
verified. The unit and increment are known; the range is not. `min`/`max` stay
null until measured — an invented range would be exactly the failure this
project exists to prevent.

Checked against the authored sequence: all heat values are multiples of 5, all
airflow values are multiples of 5, drum is 80 throughout. **The existing
sequence is fully reachable and needs no correction.**

---

## 2. The domain model

### Machine

```ts
interface Machine {
  id: MachineId;
  name: string;                    // "Kaleido M10"
  manufacturer: string;
  model: string;
  nominalCapacityMinG: number;
  nominalCapacityMaxG: number;

  heatingTraits: readonly MachineTrait[];
  controlChannels: readonly MachineControlChannel[];
  sensors: readonly MachineSensor[];

  /**
   * Which first-roast heuristic family this machine's profiles use by default.
   * NULL = this machine generates no first-roast plans. It still logs roasts.
   */
  firstRoastHeuristicId: HeuristicId | null;

  /** LEGACY. Display only — never matching, control logic or heuristic choice. */
  legacyTypeText: string | null;
  active: boolean;
}
```

### Traits are open

```ts
interface MachineTrait {
  type: MachineTraitType;   // ELECTRIC | GAS | RADIANT | INFRARED | CONVECTIVE
                            // | HOT_AIR | FLUID_BED | DIRECT_FIRE | INDIRECT
                            // | HYBRID | OTHER
  label?: string;           // required when type is OTHER
}
```

**`OTHER` + `label` is the escape hatch.** A heating architecture nobody has
named yet is storable without touching the entity. Same rule as processing
traits: unknown traits are stored, displayed, contribute nothing automatic, and
never block roasting.

### Control channels

```ts
interface MachineControlChannel {
  id: string;               // stable key: "heater", "airflow", "drum"
  role: ChannelRole;        // ENERGY_INPUT | AIRFLOW | AGITATION | OTHER
  label: string;            // what the run sheet prints
  unit: ChannelUnit;        // PERCENT | RPM | KPA | CELSIUS | OTHER
  unitLabel?: string;
  min: number | null;       // null = not verified
  max: number | null;
  increment: number;
  ordinal: number;
}
```

No `SECONDARY_ENERGY_INPUT` role: a machine with two elements gets **two
channels with `role: ENERGY_INPUT`**, told apart by `id` and `ordinal`. A
"secondary" role only defers the question to the third. `role` is a coarse hint
for grouping and future analysis — **never a conversion between machines.**

### Sensors

A channel is something you set. A sensor is something you read, and a
`ChargeTarget` is meaningless without knowing which one it read.

```ts
interface MachineSensor {
  id: string;               // stable key: "beadProbe", "inletProbe"
  label: string;            // what the run sheet prints: "Bead probe"
  kind: SensorKind;
  unit: ChannelUnit;        // CELSIUS for every probe we currently model
  unitLabel?: string;
}

type SensorKind =
  | "BEAN_TEMP" | "ENVIRONMENT_TEMP" | "INLET_TEMP" | "EXHAUST_TEMP"
  | "DRUM_TEMP" | "AMBIENT_TEMP" | "OTHER";
```

`kind` says **what is being measured**, which is the part that makes two
readings incomparable. `unit` says how it is expressed, and it is the weaker
claim: bean temperature and inlet temperature are both °C and still are not the
same quantity.

**The M10 declares exactly one sensor:**

```ts
sensors: [
  { id: "beadProbe", label: "Bead probe", kind: "BEAN_TEMP", unit: "CELSIUS" },
]
```

One, not several, because one is what has been verified. The M10 shows other
readings; nothing here records which probe produces them or what it is
attached to, and a `MachineSensor` entry is a claim about the machine. The same
rule that leaves drum min/max null (§1) leaves this list at length one.

### Sensor validation

Two rules, both enforced at machine-configuration time, not at plan time:

1. **`ChargeTarget.sensorId` must name a sensor on that machine.** A profile
   whose charge target reads `sensorId: "inletProbe"` on a machine declaring
   only `beadProbe` is **invalid configuration and fails to load** — not a
   warning, and not silently coerced to the first available sensor. A target
   pointing at a probe the machine does not have is a number with no meaning,
   and the failure mode of accepting it is that it looks exactly like a number
   with a meaning.

2. **`ChargeTarget.unit` must match `sensor.unit`.** A target in `CELSIUS`
   against a sensor reporting `CELSIUS` passes; anything else is rejected
   rather than converted. Unit conversion between a target and its own sensor
   would mean one of the two was recorded wrongly, and quietly fixing that
   destroys the evidence that it happened.

Neither rule compares across machines, because neither needs to: a machine
declares its sensors, and its own profiles must be consistent with them. **A
different machine may name a completely different sensor** — Example E charges
against `inletProbe` — and no rule anywhere relates the two.

### MachineBatchProfile

```ts
interface MachineBatchProfile {
  id: ProfileId;                  // THE numeric-evidence key
  machineId: MachineId;
  nominalBatchSizeG: number;
  revision: number;               // bumped on every calibration write
  batchPrior: BatchPriorProfileState | null; // null for legacy materialisations

  charge: Record<BiasValue, Sourced<ChargeTarget>>;
  /** Every NUMBER inside carries its own source — see below. */
  baseSequence: ProfileControlSequence;
  /** A PATCH onto baseSequence, not an alternate sequence. STANDARD is empty. */
  earlyEnergy: Record<BiasValue, SequencePatch>;

  dryingSeconds: Sourced<Range>;
  maillardSeconds: Sourced<Range>;

  /**
   * Compatibility storage for the roast-target baseline. These values are
   * persisted with the profile today, but they are not machine-prior outputs.
   * New domain code reads them through RoastTargetBaseline, never as machine
   * controls. Moving the JSON keys would rewrite every historical fixture for
   * no change in roast behaviour, so physical nesting is deferred.
   */
  developmentSeconds: Sourced<Range>;
  deltaBtC: Sourced<Range>;

  turningPointSeconds: Sourced<number>;
  turningPointTempC: Sourced<number>;
  dryEndTempC: Sourced<number>;
  firstCrackTempC: Sourced<number>;

  /**
   * Overrides the machine's default. NULL means INHERIT — see §4 for the one
   * limitation this creates and why it is not worth a three-state field yet.
   */
  firstRoastHeuristicId: HeuristicId | null;
}

interface RoastTargetBaseline {
  developmentSeconds: Sourced<Range>;
  deltaBtC: Sourced<Range>;
}
```

`developmentSeconds` and `deltaBtC` are therefore legacy-compatible storage,
not batch-prior authorship. The roast-target adapter is the only new-code owner
of them. A future persistence migration may nest them without changing a single
resolved value; this revision deliberately does not reinterpret old snapshots.

### Evidence isolation, batch-prior generation and coffee decisions are separate

The previous revision made one safety rule do two jobs and therefore required
all six M10 profiles to begin with identical values. That requirement is
superseded.

These are separate contracts:

1. **Empirical evidence isolation is absolute.** A roast, calibration, measured
   setpoint, phase time, probe reading, ΔBT or weight-loss result attached to one
   `MachineBatchProfile.id` may not calibrate, average into, interpolate into or
   otherwise alter another profile.
2. **Batch-prior hypothesis generation may use nominal batch size.** A
   machine-specific, versioned model may use an uninitialised profile's
   `nominalBatchSizeG` to author different `STARTING_GUESS` values before that
   profile has empirical support. This is policy generation, not evidence
   transfer.
3. **Coffee decisions never materialise or mutate a batch profile.** Density,
   moisture, process, morphology, variety, origin and producer describe a lot,
   not durable shared machine-plus-batch state. A coffee heuristic consumes the
   persisted profile and returns plan decisions only.

> **Cross-profile numeric evidence is forbidden. Batch size may be used to
> generate a labelled cold-start hypothesis.**

No profile is generated from another stored profile. A batch-prior
implementation may use the selected profile's `nominalBatchSizeG` to select an
explicitly authored rule or template, but may not derive values from another
profile's stored values or roast evidence.

For the M10 the profile-initialisation model is named
**`m10-batch-prior-v1`**. Its numeric rules are
proposed in `docs/m10-batch-prior-v1.md` but are not yet approved or
implemented. Until they are reviewed, the existing equal-valued fixtures
describe current implementation state only; they are not an architectural
requirement and must not be presented as validated batch-size recipes.

```text
Machine snapshot + uninitialised profile identity/revision
                 + profile.nominalBatchSizeG
    → m10-batch-prior-v1
    → machine/batch prior state, every generated numeric leaf STARTING_GUESS
    → persist once

persisted MachineBatchProfile + GreenCoffeeFeatures
    → generic-v1 (or a later selected coffee heuristic)
    → plan-specific biases and decision rows; profile unchanged
```

`m10-batch-prior-v1` runs only while initialising/materialising an uninitialised
M10 profile. It must not regenerate on a profile read or when another coffee is
planned. The persisted profile remains authoritative mutable state, so later
calibration survives. The batch prior may not write `MACHINE_DEFAULT`; only the
existing explicit calibration action may do that.

There is no second independent size input. In today's configured-profile model,
the prior reads `MachineBatchProfile.nominalBatchSizeG`. A future feature for
arbitrary off-profile sizes requires a separate explicit design; it must not
smuggle `plannedBatchSizeG` into this contract.

The proposed non-numeric input/output contract is stated in §6. Numeric
constants, adjustment sizes and process/morphology effects remain deliberately
unapproved.

### The source belongs to the number, not to the sequence

**A profile's sequence is machine memory, and it is edited one value at a
time.** So the source lives on each value:

```ts
interface ProfileControlSetpoint {
  channelId: string;
  value: Sourced<number | null>;
}

interface ProfileControlStep {
  stepId: string;
  stage: string;                  // display only
  trigger: StepTrigger;           // WHAT MAKES THIS STEP HAPPEN
  setpoints: readonly ProfileControlSetpoint[];
}

type ProfileControlSequence = readonly ProfileControlStep[];
```

### A step says what makes it happen

`atSeconds: number | null` was not enough, and transcribing the M10's real
sequence is what exposed it. **Sixteen of seventeen authored stages have no
clock position at all.** `null` was carrying the entire meaning of *"wait for
BT ~95°"*, *"at dry end"*, *"20 s after first crack"* — and carrying it nowhere.
The trigger lived in run-sheet display code, which made a saved plan **not
self-contained**: rewriting that code would change what an old plan meant, and
a copied reference roast could not say what caused its step to fire.

```ts
type StepTrigger =
  | { kind: "TIME";          atSeconds: Sourced<number> }
  | { kind: "TIME_WINDOW";   seconds: Sourced<Range> }
  | { kind: "SENSOR_VALUE";  sensorId: string; unit: ChannelUnit; value: Sourced<number> }
  | { kind: "SENSOR_WINDOW"; sensorId: string; unit: ChannelUnit; range: Sourced<Range> }
  | { kind: "ROAST_EVENT";   event: RoastEventValue; afterSeconds?: Sourced<number> }
  | { kind: "PHASE_FRACTION"; phase: RoastPhaseValue; fraction: Sourced<number> }
  | { kind: "MANUAL_CUE";    label: string };
```

**Four of these exist because the authored sequence needs them**, not because a
general workflow engine seemed nice:

| The instruction says | Kind | Why not something simpler |
|---|---|---|
| `~0:15–0:20` | `TIME_WINDOW` | 17 is a claim the instruction never made |
| `BT ~135–140°` | `SENSOR_WINDOW` | 137 is likewise not what it says |
| `FC + 0:20` | `ROAST_EVENT` + `afterSeconds` | there is no absolute time to store |
| Maillard rows | `PHASE_FRACTION` | the bead temperature is **interpolated** from this profile's dry-end and first-crack anchors — freezing it detaches it from the anchors the moment either is calibrated |

**A sensor trigger names its probe**, for the identical reason `ChargeTarget`
does: 165 °C on a bead probe is not 165 °C on an inlet probe. Same validation
rule, same failure mode if skipped.

**Every numeric component of a trigger is `Sourced`** — the window bounds, the
`afterSeconds`, the fraction. They are authored numbers like any other, and
labelling the trigger as a whole would recreate the container-level problem one
level down.

### A phase owns how its own fraction resolves

`PHASE_FRACTION` is one shape doing two genuinely different jobs:

| | Progress runs | Resolves to |
|---|---|---|
| `MAILLARD 0.45` | between two **sensor anchors** — dry end → first crack | a temperature |
| `DEVELOPMENT 1.0` | as a **duration** after first crack | a window of seconds |

**Defining `PHASE_FRACTION` as one arithmetic operation would force one of those
to be expressed as the other.** So the basis belongs to the phase, not to the
trigger:

```ts
const PHASE_PROGRESS_BASIS = {
  DRYING:      { kind: "SENSOR_ANCHORS",  from: "chargeTempC",  to: "dryEndTempC" },
  MAILLARD:    { kind: "SENSOR_ANCHORS",  from: "dryEndTempC",  to: "firstCrackTempC" },
  DEVELOPMENT: { kind: "TARGET_DURATION", after: "FIRST_CRACK_START", window: "developmentSeconds" },
};
```

Putting it on the trigger instead would make all four Maillard rows restate the
same rule — and the day the rule changed, four triggers would have to agree to
change with it. A trigger says only *which phase* and *how far through*, which
is all the roast instruction ever said.

### The profile stores the relationship; the plan snapshots the result

Both, and for different reasons.

```
  MachineBatchProfile   PHASE_FRACTION(MAILLARD, 0.45)      the relationship
  ResolvedPlan          177.6 °C at beadProbe               the result, frozen
                        from dryEndTempC 165 · firstCrackTempC 193
                        source: starting guess
```

Keeping only the relationship means an old plan silently re-reads today's
anchors and stops describing the roast that was actually run. Keeping only the
result detaches the profile's guidance from the anchors it came from, so
calibrating dry end changes nothing. Keeping both gives the behaviour that
matters:

> Dry end is later calibrated 165 → 168. A **new** plan's Maillard cue moves.
> The **old** saved plan's cue does not, and still names the two anchors and the
> fraction it was worked out from.

**A derived cue inherits the weakest of its inputs.** `177.6` looks far more
exact than `165` and `193`; it is not better evidence, and labelling it
`CALCULATED` while an input is still a guess would quietly promote it. And a cue
whose anchor was never recorded does not resolve at all — a number interpolated
from a missing endpoint looks exactly like one interpolated from a measurement.

**`atSeconds` is gone from the profile.** It survives only where a clock time
was genuinely *observed* — in the execution record of a roast that ran. `null`
is not left doing double duty as *"cue-driven, cue stored somewhere else."*

**`Sourced<ControlSequence>` was too coarse and would have corrupted the label
within months.** Suppose an 800 g base sequence holds four authored guesses and
real evidence justifies changing exactly one — `s5 heater 80 → 75`. With one
source on the container there are only two moves, and both lie:

| Choice | The lie it tells |
|---|---|
| `source = ADJUSTED` | the three untouched values were adjusted too |
| `source = STARTING_GUESS` | the deliberate change never happened |

Calibration makes it worse. Approving one well-evidenced heater transition would
promote **all seventeen steps** to *Machine default*, most of them still the
original authored guesses — and §5 exists precisely to stop unearned machine
defaults appearing. A container-level source routes straight around it.

So the rule that produced `Sourced<T>` in the first place — *a value and its
origin must be hard to separate* — applies at the depth the value is actually
editable. The same holds for a patch's overrides:

```ts
interface SequencePatch {
  setpointOverrides: readonly {
    stepId: string; channelId: string; value: Sourced<number>;
  }[];
  triggerOverrides: readonly {
    stepId: string; trigger: StepTrigger;
  }[];
}
```

**The executable plan stays plain.** `resolvePlan()` strips the sources into a
parallel list the run sheet can read, so nothing driving the machine carries a
label.

A keyed side-table of sources would also have worked, and is rejected for one
reason: it makes copying a value *without* its origin the easy path, which is
the mistake this type exists to prevent.

### ChargeTarget — a number with a measurement meaning

```ts
interface ChargeTarget {
  sensorId: string;         // which of the machine's sensors this reads
  value: number;
  unit: ChannelUnit;
}
```

A bare `211` loses what it means. **213 °C on an M10 bead probe is not 213 °C
on another machine's inlet probe**, and storing both as plain numbers invites
exactly the comparison this document forbids. Tying the target to a sensor
makes the incomparability explicit in the type.

### ControlSequence — replaces `{ heat, air, drum }`

```ts
interface ControlStep {
  /** Stable across edits. Corrections reference THIS, never the display text. */
  stepId: string;
  stage: string;
  atSeconds: number | null;
  setpoints: readonly ControlSetpoint[];
}

interface ControlSetpoint {
  channelId: string;
  value: number | null;
}
```

**This is the change that de-M10s the model.** `heat`, `air` and `drum` stop
being domain fields and become three of the M10's configured channels.

### Corrections — machine-generic

```ts
type RoastCorrection =
  | { kind: "STEP_TIMING_CHANGE";      stepId: string; deltaSeconds: number }
  | { kind: "CHANNEL_SETPOINT_CHANGE"; stepId: string; channelId: string; actualValue: number }
  | { kind: "DROP_TIMING_CHANGE";      deltaSeconds: number }
  | { kind: "OTHER";                   stepId?: string; note: string };
```

`RAISE_HEAT`, `HOLD_AIR` and `CHANGED_DRUM` are gone — they hard-coded three
channels. `CHANNEL_SETPOINT_CHANGE` expresses any change to any channel on any
machine, including a machine with two energy inputs or none.

**Corrections address a `stepId`, never a stage string.** Renaming a stage must
not silently re-target a historical correction.

**`OTHER` is never materialised automatically.** It surfaces for confirmation.

### GreenCoffeeFeatures

```ts
interface GreenCoffeeFeatures {
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
  beanMorphology: BeanMorphology | null; // typed before any heuristic may read it
  baseProcess: BaseProcessValue;
  processingTraits: readonly ProcessingTrait[];
  variety: string | null;
  origin: string | null;
  producer: string | null;
  extra: readonly GreenFeature[];        // escape hatch for future measurements
}

interface ProcessingTrait {
  type: ProcessingTraitType;   // ANAEROBIC | CARBONIC_MACERATION | EXTENDED_FERMENTATION
                               // | YEAST_INOCULATED | THERMAL_SHOCK | CO_FERMENTED
                               // | DECAF | OTHER
  label?: string;              // required when OTHER
}
```

`BeanMorphology` is intentionally a contract placeholder here, not an invented
taxonomy. Its closed values and validation must be approved before
`generic-v2` may treat morphology as an automatic input.

`GreenLot.originalProcessText` is kept verbatim, always. Variety, origin and
producer are recorded inputs but remain context/similarity until separately
earned. `generic-v1` uses density for charge bias and moisture for early-energy
bias; process and processing traits are context only. Bean size/morphology is a
candidate `generic-v2` input, but must first earn a typed, validated
representation and an approved rule; a free-text `extra` key may not move a
plan.

**`extra` is a bootstrap, not a permanent home.** A feature may live there while
it is merely recorded. **The moment a heuristic reads it, it earns a typed,
validated field** — a decision must never depend on an arbitrary string key
whose spelling nothing enforces.

### `resolvePlan()` — one sequence, one order, no alternatives

The selected persisted profile supplies the complete labelled starting basis;
the selected coffee heuristic supplies decisions, and the user supplies a cup
goal. `resolvePlan()` turns them into one immutable executable plan.
**There is exactly one interpretation of each step below.** Where two were
previously possible, one is chosen here and the other is closed.

#### Early energy is a patch, not an alternate sequence

```ts
interface SequencePatch {
  setpointOverrides: readonly { stepId: string; channelId: string; value: number }[];
  timingOverrides:   readonly { stepId: string; atSeconds: number }[];
}
```

`earlyEnergy.STANDARD` is `{ setpointOverrides: [], timingOverrides: [] }` — an
empty patch, and a valid one. `STRONGER` and `GENTLER` change the few early
steps that differ.

**Three complete sequences was the alternative, and it is rejected.** The three
would be identical from the Maillard phase onward, so every later edit would
have to be made three times, and the first time someone made it twice the
profile would encode a difference between biases that nobody intended and
nobody could see. A patch cannot drift from its base, because it *is* the
difference.

The cost is real and worth naming: a patch cannot be read on its own — you
resolve it to know what it does. That is a worse debugging experience and a
better correctness guarantee, and correctness wins here.

**A patch may only reference steps that exist.** An override naming a `stepId`
absent from `baseSequence` fails resolution loudly. It may not add or remove
steps: a bias changes how the machine is driven through the roast, not what the
steps of the roast are. A bias needing its own step is a different base
sequence, and therefore a different profile.

**A trigger override may change WHEN a step fires, never WHAT KIND of thing
fires it.** Once `atSeconds` left the profile, `triggerOverrides` had to be
re-read: it carries a replacement `StepTrigger`, and the replacement must be the
same kind.

| Current | Override | |
|---|---|---|
| `TIME(0)` | `TIME(10)` | retimed — the case it exists for |
| `SENSOR_WINDOW 135–140` | `SENSOR_WINDOW 136–139` | narrowed — same kind of claim |
| `PHASE_FRACTION(MAILLARD, 0.45)` | `TIME(45)` | **refused** |
| `SENSOR_WINDOW 135–140` | `SENSOR_VALUE 137` | **refused** |

*"45% through Maillard"* and *"at 0:45"* are not the same instruction, and
swapping one for the other fabricates a roast nobody planned. This is the
semantic-trigger form of the `null + 20 → 20` bug corrections already refuse.
There is no defined transformation between kinds to fall back on, and inventing
one would be inventing the roast.

**A patch override's source travels with its value.** Keeping the base leaf's
label would show a measured `100` as a starting guess, and nobody could then
find out where it came from. The neighbour it did not touch keeps the base's
own label, and an empty `STANDARD` patch preserves every leaf exactly.

#### The order, and what each stage may touch

```
1. base            CLONE profile.baseSequence — the profile is never mutated
2. early energy    apply the SELECTED bias's patch
3. cup goal        compose offsets onto the phase windows       ← TARGETS ONLY
4. charge          select the bias's target, validate its sensor
5. validate        the COMPOSED result, not the base
6. snapshot        freeze all of the above onto the plan
```

**Validation runs last, on what composition produced.** Validating the profile
first and then trusting the patch because it came from the same profile is the
easy mistake: a valid base (`s6 heater 95`) plus an unreachable override (`103`,
off the heater's 5-step grid) composes to something the machine cannot do, and
each half looks fine on its own.

**Step 1 clones.** Replacing a `PHASE_FRACTION` trigger with its resolved
`SENSOR_VALUE` in place is the tempting implementation — and it corrupts the
live profile for every later plan in the session. Persistence tests do not catch
it, because nothing was persisted.

Each stage may touch exactly what its row says and nothing else. Steps 1–2
produce the sequence; step 3 does not touch it; step 4 does not touch it.

#### Step 3 changes targets, never the sequence

**Stated explicitly, because the previous wording allowed the wrong reading.**
A cup goal's Maillard, development and ΔBT offsets **do not move any
`ControlStep.atSeconds`.** They compose onto the profile's phase expectations
to produce the windows the run sheet judges the roast against:

```ts
resolvedTargets = {
  dryingSeconds:      profile.dryingSeconds,                              // unchanged by goal
  maillardSeconds:    offset(profile.maillardSeconds,    goal.maillardOffsetSeconds),
  developmentSeconds: offset(roastTarget.developmentSeconds, goal.developmentOffsetSeconds),
  deltaBtC:           offset(roastTarget.deltaBtC,           goal.deltaBtOffsetC),
}
```

So a cup goal changes **what the roaster is aiming at**, not **what the machine
is set to**. That is the honest model of what a cup goal is: development time is
an outcome the roaster steers toward by watching the roast, not a control
setpoint that can be dialled in at 0:00. Pretending the goal edited a control
step would fabricate a causal link the machine does not have — the app cannot
make development last 1:30 by writing 1:30 into a sequence.

Drying is deliberately excluded: it is where the profile's own energy delivery
dominates, and no cup goal currently claims to move it.

#### Step 5 — validation is a hard failure

For every setpoint in the resolved sequence:

| Check | Rule |
|---|---|
| Channel exists | `channelId` names a channel on **this** machine |
| Within range | `min <= value <= max`, each bound skipped when null |
| On the grid | reachable at the channel's `increment` |
| Step exists | every patch and correction `stepId` is in the sequence |
| Sensor | `charge.sensorId` exists on the machine, units match (§2) |

```ts
const isReachable = (channel, value) => {
  const base = channel.min ?? 0;
  const steps = (value - base) / channel.increment;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
};
```

The epsilon is not decoration. Example E's gas channel steps by `0.1 kPa`, and
`(2.9 - 0) / 0.1` is `28.999999999999996` in IEEE 754 — an exact-equality test
would reject a setting the machine can actually produce.

**The failure is real but sparse**, which is the trap. `3.2 / 0.1` lands exactly
on `32`, so a test written around a guessed value passes with or without the
epsilon and proves nothing. `0.3`, `0.7` and `2.9` over `0.1` are the cases that
actually bite, and one of those has to be the one in the test.

**An unreachable value fails the resolution.** The plan is not saved, not
rounded to the nearest reachable value, and not saved-with-a-warning. Rounding
silently would mean the plan says one thing and the machine does another, and
every downstream comparison would then be against a number nobody ran.

#### Step 6 — the snapshot is the plan

```ts
interface ResolvedPlan {
  resolvedSequence: ControlSequence;   // PLAIN. Nothing driving the machine
  resolvedCharge: ChargeTarget;        // needs to carry a label.
  resolvedTargets: PhaseTargets;       // after the goal offsets

  /** One entry per resolved number, so the run sheet can still explain it. */
  resolvedSources: readonly ResolvedSourceEntry[];

  machineSnapshot: MachineSnapshot;    // channels and sensors as they were
  profileRevision: number;
}

interface ResolvedSourceEntry {
  stepId: string;
  /** Null means the step's own timing rather than a channel setpoint. */
  channelId: string | null;
  source: NumberSourceValue;
  /** Set when an early-energy patch supplied this value rather than the base. */
  fromBias?: BiasValue;
}
```

### LotVote — records why a lot could speak to *that* decision

```ts
interface LotVote {
  lotId: LotId;
  roastId: RoastId;
  batchLabel: string;
  axis: "charge" | "earlyEnergy";
  /** The STORED final bias for this axis. Never derived from a temperature. */
  bias: BiasValue;
  shortlistReasons: readonly ShortlistReason[];
  eligibility: AxisEligibility;
}

interface AxisEligibility {
  /** The measurement THIS axis reads: density for charge, moisture for early. */
  measurement: "density" | "moisture";
  candidateValue: number;
  targetValue: number;
  band: BandValue;              // shared by both, which is why it may vote
  heuristicId: HeuristicId;     // whose bands these were
  heuristicVersion: string;
}
```

**`shortlistReasons` alone is not an explanation**, because the question that
put a lot on the screen need not be the one that let it vote. A lot may enter on
`NEAREST_MOISTURE` and vote on **charge**, because eligibility asks about its
*density* (`first-roast-selection.md` §4, Example B2). A record saying only

> Rwanda · nearest by moisture · voted STANDARD on charge

reads like a bug years later, when the logic was correct. Storing the axis
eligibility makes it read:

> Rwanda · charge vote · density 825 g/L vs target 845 g/L — both HIGH under
> `generic-v1`

which is checkable by someone who has forgotten the rule, and still checkable
after `generic-v2` moves the bands, because the version that judged it is
recorded beside it.

**A patch override's source wins for the value it replaced**, and only for that
value. Every untouched number keeps the base sequence's own label. That is what
lets one run sheet row read *"measured on batch 14"* while the row above still
reads *"starting guess"* — the truth about a profile calibrated in one place.

Stored by value on the plan (§6). Editing the profile afterwards, or calibrating
one of its fields, **changes nothing about a plan already made**. The plan is a
record of a decision, not a query that re-runs.

---

## 3. The evidence boundary

```
1. SAME LOT + same MachineBatchProfile.id          strongest
2. OTHER LOTS + same MachineBatchProfile.id        local empirical evidence
3. GENERIC GREEN-COFFEE HEURISTIC                  portable starting knowledge
4. DIFFERENT machine, or different profile         NO numeric transfer
```

**`MachineBatchProfile.id` is the key.** Not batch size, not machine plus size
inferred at read time. **Profile identity is never re-derived from
`greenInGrams`** — the plan records `machineBatchProfileId` at planning time and
that is the only thing matching consults.

Never pooled across profiles: charge targets, any channel setpoint, phase
times, turning point, dry-end and first-crack readings, ΔBT, weight loss.

This forbids **cross-profile empirical transfer**, not the use of an
uninitialised selected profile's authored `nominalBatchSizeG` as an input to
`m10-batch-prior-v1`.
`profile nominal batch size → labelled STARTING_GUESS` is allowed;
`700 g roast result → 800 g profile value` is not. A batch-prior rule is
versioned policy. A roast result is evidence. They must never be conflated.

### Roasts with no machine

`Roast.roaster` is nullable. Such a roast:

- **remains visible** in the roast log,
- **may appear** as same-lot historical context,
- **is excluded from every machine/profile numeric pool**,
- is labelled **"machine not recorded — excluded from machine evidence"** rather
  than dropped silently.

### Roasts with no batch profile

Every **new** plan persists `machineBatchProfileId`. Every **existing** roast
predates the field, and there is exactly one honest thing to do with most of
them.

| Case | Action |
|---|---|
| A trustworthy explicit record of the planned machine *and* batch size exists | Migrate deliberately to that profile |
| Anything less | `machineBatchProfileId = null` |

`null` is not a broken row. Such a roast:

- **remains visible** in the log, with everything it recorded;
- **may appear** as same-lot narrative history — *"you roasted this lot in
  March"* — because that is a true statement needing no profile;
- **is excluded from every profile numeric pool** — charge, setpoints, phase
  times, probe readings, ΔBT, weight loss;
- **casts no history vote**, having no stored bias either
  (`first-roast-selection.md` §4);
- **may be assigned a profile by hand later**, when a human knows what it was.

> **`greenInGrams` is a scale reading, and it is never the profile.**

A roast recording `598 g` **must not** map to the 600 g profile. It is what the
scale said after the roaster stopped pouring, and 598 could have been a 600 g
plan slightly under, a deliberate 595 g test, or a 1000 g profile abandoned
early. The profile is what the roaster *intended*, the scale is what *happened*,
and no arithmetic recovers the first from the second. Inferring it would fill
the evidence pools with confident guesses, which is worse than leaving them
empty — an empty pool says "no evidence" and a guessed one says "evidence".

**Seed and fixture data may declare its profile explicitly**, because that is a
fixture stating its own intent, not the app inferring one. What is forbidden is
deriving profile identity from a recorded weight at runtime.

**Explicit intent must still RESOLVE.** A record naming machine `m10` and size
`650 g` says what the roaster meant; it does not conjure a `MachineBatchProfile`
that never existed. Assigning a phantom `m10-650` would give it an evidence pool
of its own, anchored to a configuration nobody ever ran — so migration looks the
pair up among **configured** profiles and falls back to `null` when it finds
nothing. The unresolved pair is kept as context, because *"you planned 650 g on
the M10"* stays true and a human may still act on it. The same check guards a
hand assignment: knowing which drum you used does not prevent mistyping an id.

### Visible is not copyable

Three questions live close together, and the last two share one boundary:

| | May be shown | May be pooled | May be a plan basis |
|---|---|---|---|
| Same lot, **same profile** | yes | yes | yes |
| Same lot, **other profile** | yes | no | **no** |
| Same lot, **no profile recorded** | yes | no | **no** |

A reference roast of this lot at 600 g belongs on an 800 g plan's screen —
*"batch 10 · reference at 600 g"* is worth seeing. It must not win the reference
branch, because its numbers are 600 g numbers. The same holds for a legacy roast
still carrying an `APPROVED` flag: that flag is a judgement about the coffee,
not permission to copy readings across a boundary nobody recorded.

**The boundary is checked before any reference or approval flag is consulted**,
so `first-roast-selection.md` §2.1 never sees a reference it is not allowed to
use. Both answers derive from one evaluation rather than being computed twice —
they cannot disagree.

### What may travel

Abstract decisions. A future analysis might ask whether dense, high-moisture
coffees benefit from `STRONGER` early energy across machine types. That is a
hypothesis about a **decision**, and the model supports asking it because plans
store biases, machine and outcome together. It is **not** permission to share
the setpoints underneath.

---

## 4. Heuristics are selectable, not universal

**Green features may be portable. That does not make one bias rule valid on
every roasting technology.**

`Machine.firstRoastHeuristicId`, optionally overridden per profile, names the
coffee-heuristic family. The live implementation currently uses `generic-v1`;
`generic-v2` is reserved for later, separately approved coffee rules.
`m10-batch-prior-v1` is not a first-roast heuristic: it initialises an
uninitialised M10 batch profile once, before any coffee is planned. A future
fluid-bed machine may select a different coffee heuristic and may have its own
profile-initialisation policy. Either way **no empirical numeric setting
transfers in either direction** — that is governed by §3 and is independent of
which policy ran.

No second family is built now. The domain only has to allow one.

### A machine need not support first-roast planning at all

**Existing as a `Machine` is not a claim that the app can plan on it.** Those
are separate facts, and conflating them is how the M2 sample roaster would end
up receiving M10 reasoning under a different name.

```ts
const effectiveHeuristicId = (machine, profile) =>
  profile.firstRoastHeuristicId ?? machine.firstRoastHeuristicId;   // may be null

const canGenerateFirstRoastPlan = (machine, profile) =>
  profile != null && effectiveHeuristicId(machine, profile) != null;
```

**Availability is derived from a configured profile plus a selected heuristic**
— never from the existence of a `Machine` row. Both halves are required, and
each fails for its own honest reason:

| State | Result |
|---|---|
| Profile exists, heuristic selected | Plans generated |
| Profile exists, no heuristic anywhere | *"No first-roast rule is configured for this machine."* |
| Heuristic selected, no profile for this batch size | *"No profile configured at this batch size."* |
| Neither | Roasts log normally; nothing is generated |

The seeded fleet, stated exactly:

| Machine | Profiles | Heuristic | Auto-planning |
|---|---|---|---|
| Kaleido M10 | six authored; batch-prior revision pending | live `generic-v1`; proposed profile initialiser `m10-batch-prior-v1` | **yes, through `generic-v1`** |
| Kaleido M2 | none authored | `null` | no |
| Probat P12 | none authored | `null` | no |

The M2 and the P12 get `null` **because nobody has authored a profile or chosen
a rule for them** — not because of anything about sample roasters or gas drums.
The moment someone authors a profile and deliberately selects a heuristic, they
plan. Until then the app declines to guess, which is the whole point: an M2 with
`generic-v1` silently inherited would resolve its biases against numbers nobody
has ever measured on an M2.

**A roast still logs on all three today.** Machines that cannot plan are not
second-class; they are machines the app has not been taught yet.

**One limitation, stated rather than hidden.** `profile.firstRoastHeuristicId`
uses `null` to mean *inherit from the machine*, so a single profile **cannot**
opt out while its machine opts in. No such case exists, and inventing a
three-state field to express one would cost more than it buys. If one ever
arises, that is the change to make — deliberately, not by discovering it works
by accident.

---

## 5. Calibration is a protected promotion

**A client may not write `source: MACHINE_DEFAULT`.** "Machine default" is a
claim about the machine, and a generic profile update must not be able to
assert it.

```ts
approveCalibration({
  profileId, revision,        // optimistic: rejects if the profile moved
  target: CalibrationTarget,  // exactly ONE number
  proposedValue,
  evidenceReviewed,           // measurement, n, distinct lots, the values seen
  approvedByUserAt,
})

/** Addresses one number — INCLUDING which container owns it. */
type CalibrationTarget =
  | { kind: "PROFILE_FIELD"; field: "dryEndTempC" | "firstCrackTempC" | /* … */ }
  | { kind: "CHARGE"; bias: BiasValue }
  | { kind: "BASE_SETPOINT"; stepId: string; channelId: string }
  | { kind: "EARLY_ENERGY_SETPOINT"; bias: BiasValue; stepId: string; channelId: string };
```

**A step id and a channel id are not a complete address.** Once early energy
became a patch, `s6 / heater` names two different numbers:

```
  baseSequence           s6  heater   95
  earlyEnergy.STRONGER   s6  heater  100
```

Those are **different calibration claims** — one about the machine's standard
sequence, one about the STRONGER deviation from it. Approving *"s6 heater =
machine default"* without naming the container would write to whichever the
code happened to reach first, and the audit line would not record which was
meant.

Only this action may set `MACHINE_DEFAULT`, and it bumps `revision`.

**Every write that could change a future resolved plan bumps the revision** —
base setpoints, early-energy patch values, numeric trigger leaves, charge
targets, phase anchors, phase windows and the ΔBT base. A branch that did not
would let two materially different configurations both call themselves
revision 4, and a decision record citing that revision would no longer identify
what it was resolved against.

**The record stores the claim, not just the result:**

```ts
interface CalibrationRecord {
  profileId; fromRevision; toRevision;
  target;                    // replayable
  targetPath;                // readable: "STRONGER early energy · s6 · heater"
  previousValue; previousSource;
  approvedValue; approvedSource;   // always MACHINE_DEFAULT
  evidenceReviewed;                // what the roaster was shown
  approvedByUserAt;
}
```

The question worth answering later is not *what is this number* but *why did
this become a machine default* — and without `previousValue` the record cannot
even say whether the approval changed anything.

### What persistence must not quietly do

| Stored as | Must never become | Because |
|---|---|---|
| `PHASE_FRACTION(MAILLARD, 0.45)` | `177.6 °C` | the row detaches from its anchors, and calibrating dry end then changes nothing |
| `SENSOR_WINDOW 135–140` | `137` | a claim the instruction never made |
| `ROAST_EVENT + afterSeconds 20` | an absolute time | there was no absolute time |
| `{ setpointOverrides: [], triggerOverrides: [] }` | `null` | `[]` is *STANDARD means no difference from base*; `null` reads as *nobody configured this* — the same distinction corrections draw |

**Calibrating an anchor must not write derived values back into the profile.**
Promoting `dryEndTempC` leaves every Maillard fraction exactly as it was; those
resolve afresh the next time a plan is made. Caching the resolved cue into
machine memory would recreate the detachment the fraction exists to prevent.

**One approval promotes one number.** `SEQUENCE_SETPOINT` names a step and a
channel because that is the unit the evidence is about: six roasts supporting
*heat 75 at s5* say nothing whatever about *air 35 at s2*, and promoting the
whole sequence on that evidence would manufacture fifteen machine defaults
nobody reviewed.

**The 6-roast / 2-lot threshold only exposes the review.** It writes nothing,
ever. Crossing it makes a button appear.

Ordinary edits still work and are labelled `ADJUSTED` — a hand-typed value is
an adjustment, not a machine default.

---

## 6. Versioning — what a saved plan retains

```ts
type RecordedFeatureValue = number | string | boolean | readonly string[] | null;

interface HeuristicFeatureRecord {
  name: string;
  value: RecordedFeatureValue;       // exact value seen by this invocation
  affects: readonly string[];         // empty for context/ignored
  reason: string;
}

type M10BatchPriorReasonId =
  | "M10_V1_CHARGE_BY_NOMINAL_LOAD"
  | "M10_V1_HEATER_BY_NOMINAL_LOAD"
  | "M10_V1_SOAK_BY_NOMINAL_LOAD"
  | "M10_V1_TP_BY_NOMINAL_LOAD"
  | "M10_V1_PHASES_BY_NOMINAL_LOAD"
  | "M10_V1_EARLY_ENERGY_ONE_INCREMENT"
  | "M10_V1_RETAIN_AUTHORED_TRIGGERS"
  | "M10_V1_RETAIN_AUTHORED_AIRFLOW"
  | "M10_V1_RETAIN_AUTHORED_DRUM"
  | "M10_V1_RETAIN_PROBE_EVENT_EXPECTATIONS";

type BatchPriorAuthoredTarget =
  | {
      kind: "CHARGE_TARGET";
      bias: BiasValue;
      value: ChargeTarget;
    }
  | {
      kind: "PROFILE_RANGE";
      field: "dryingSeconds" | "maillardSeconds";
      value: Range;
    }
  | {
      kind: "PROFILE_SCALAR";
      field: "turningPointSeconds" | "turningPointTempC" | "dryEndTempC" | "firstCrackTempC";
      value: number;
    }
  | {
      kind: "BASE_SETPOINT";
      stepId: string;
      channelId: string;
      value: number | null;
    }
  | {
      kind: "EARLY_ENERGY_SETPOINT";
      stepId: string;
      channelId: string;
      bias: BiasValue;
      value: number | null;
    }
  | {
      kind: "BASE_TRIGGER" | "EARLY_ENERGY_TRIGGER";
      stepId: string;
      bias?: BiasValue;
      value: StepTrigger;
    };

interface BatchPriorAuthoredReason {
  inputFields: readonly ["machine", "nominalBatchSizeG"];
  reasonId: M10BatchPriorReasonId;
  reason: string;
  source: "STARTING_GUESS";
  targets: readonly BatchPriorAuthoredTarget[];
}

interface M10BatchPriorInput {
  machine: MachineSnapshot; // machine/config only; no other profile's numeric state
  profile: {
    machineBatchProfileId: ProfileId;
    profileRevision: number;
    nominalBatchSizeG: number; // sole size authority
  };
}

interface M10BatchPriorMaterialization {
  model: { id: "m10-batch-prior-v1"; version: string };
  machineId: string;
  machineBatchProfileId: ProfileId;
  profileRevisionAtMaterialization: number;
  nominalBatchSizeG: number;
  materializedAt: string;
  reasons: readonly BatchPriorAuthoredReason[];
}

interface RoastPlanDecisionRecord {
  // Snapshotted from persisted profile state; null only for profiles that
  // predate batch-prior metadata, never because a read regenerated it.
  batchPrior: M10BatchPriorMaterialization | null;

  heuristicId: HeuristicId;
  heuristicVersion: string;
  greenCoffeeFeatures: GreenCoffeeFeatures;
  featuresUsed: readonly HeuristicFeatureRecord[];
  featuresIgnored: readonly HeuristicFeatureRecord[];
  contextFeatures: readonly HeuristicFeatureRecord[];

  initialChargeBias: BiasValue;
  initialEarlyEnergyBias: BiasValue;
  reasons: readonly DecisionRow[];         // every row, zero-contribution included

  historyVotes: readonly LotVote[];        // one per contributing lot, per axis
  historyCorrection: HistoryCorrection | null;

  finalChargeBias: BiasValue;
  finalEarlyEnergyBias: BiasValue;

  machineBatchProfileId: ProfileId;
  profileRevision: number;
  machineSnapshot: MachineSnapshot;        // channels and sensors as they were
  nominalBatchSizeG: number;
  selectedProfileSnapshot: MachineBatchProfile; // persisted state, captured by value

  resolvedSequence: ControlSequence;       // after the early-energy patch
  resolvedCharge: ChargeTarget;
  resolvedTargets: PhaseTargets;           // after the cup-goal offsets
  cupGoal: CupGoalValue;
  chargeEligibleLots: readonly LotId[];          // in the target's density band
  earlyEnergyEligibleLots: readonly LotId[];     // in the target's moisture band
}
```

Before implementation, the runtime REST contract must express the closed batch
prior authorship variants in Zod. They record independently authored values,
not deltas from a shared baseline or another profile. Zod continues to own the
wire shape independently of these domain interfaces; there is no manually
maintained REST interface layer between them.

`m10-batch-prior-v1` receives no green-coffee input. `generic-v1` receives the
persisted profile plus the coffee features and uses density for charge bias and
moisture for early-energy bias; process and processing traits are context only.
A future `generic-v2` may add approved morphology or process rules. Variety,
origin and producer remain context/similarity until separately earned. Every
known coffee value is retained even when ignored, so a later heuristic review
can reproduce what that version knew and chose not to use.

A later profile edit or heuristic change **never alters an old plan**. The
record is what happened, not a function to re-run.

### Batch-prior version review and adoption

A materialised prior is durable. Publishing `m10-batch-prior-v2` makes a review
available; it does not rewrite any profile.

The review distinguishes:

- **pristine generated prior:** zero real roasts on the profile and zero
  calibrated leaves. The user may explicitly adopt a complete v2 replacement
  or keep the current version;
- **used and/or calibrated profile:** actual roast usage or calibration exists.
  Automatic rebasing is unavailable. Review may explain the new version, but a
  future deliberate migration flow must preserve earned evidence.

Adoption never merges leaves across versions, computes deltas between versions,
or borrows values from another profile. It records the old and new model
identity, the exact nominal size, the explicit action and the replacement
history. `MACHINE_DEFAULT` leaves cannot be silently rebased. There is no
automatic merge policy in this revision.

### Outcome learning and evidence eligibility

Technical assessment, descriptive sensory result and preference/goal fit are
separate records. A technical assessment is a closed set of observations, not
a universal score. Missing observations stay unknown; target misses stay plan
differences and do not become defects.

Eligibility is evaluated per use case. Narrative sensory history remains
visible. Same-lot copy requires reconstructable execution under its existing
rules. Machine calibration requires a stronger, explicit technical review. If
an observation has no approved disqualifying rule, it is recorded and marked
for review rather than silently included or automatically rejected.

---

## 7. Renames and replacements

| Today / previously planned | Becomes |
|---|---|
| `Roaster` | `Machine` — extended, not new |
| `Roaster.type` free text | `Machine.heatingTraits[]`; string kept as `legacyTypeText`, display only |
| `BatchLine` | `MachineBatchProfile` |
| `BATCH_LINE_SIZES` global | `Machine`'s configured profiles |
| `SEEDED_LINES` | `authoredStartingProfiles(machine)` |
| `HEAT_INCREMENT` / `AIR_INCREMENT` / `DRUM_INCREMENT` | `channel.increment` |
| `isReachable(control, value)` | `isReachable(channel, value)` |
| `ControlStep { heat, air, drum }` | `ControlStep { stepId, stage, atSeconds, setpoints[] }` |
| `RAISE_HEAT` / `HOLD_AIR` / `CHANGED_DRUM` | `CHANNEL_SETPOINT_CHANGE { stepId, channelId, actualValue }` |
| `plannedBatchSizeG` as evidence key | `machineBatchProfileId` |
| `charge: Sourced<number>` | `charge: Sourced<ChargeTarget>` |
| `fermentation: FermentationValue` | `processingTraits: ProcessingTrait[]` |
| `FermentationValue.UNSPECIFIED` | deleted — `processingTraits: []` is "nothing stated" |
| `SAME_FERMENTATION` shortlist question | `SHARED_PROCESSING_TRAITS` |
| `earlyHeatBias` | `earlyEnergyBias` |
| `earlyEnergy: Record<Bias, Sourced<ControlSequence>>` | `Record<Bias, Sourced<SequencePatch>>` — a patch onto `baseSequence` |
| `Machine.firstRoastHeuristicId: HeuristicId` | `HeuristicId \| null` — null means this machine generates no plans |
| `MachineSensor` referenced but undefined | defined in §2, with `kind`, `unit` and two validation rules |
| `GreenLot.heatTolerance` + `toleranceConfidence` | deleted — replaced by the two biases |

**Unchanged:** `Sourced<T>` and the six labels, same-lot controlled iteration,
reference copying with materialised corrections, shortlist-not-score, `null` vs
`[]` for corrections.

---

## 8. Worked examples E–I

Examples A–D (the M10 decision path) are in `first-roast-selection.md` §4b.

### E · A second machine reusing `generic-v1`

```ts
{
  name: "Hypothetical 5 kg gas drum",
  nominalCapacityMinG: 2000, nominalCapacityMaxG: 5000,
  heatingTraits: [{ type: "GAS" }, { type: "DIRECT_FIRE" }],
  firstRoastHeuristicId: "generic-v1",          // opts in
  controlChannels: [
    { id: "gas",     role: "ENERGY_INPUT", label: "Gas",     unit: "KPA",     min: 0, max: 5, increment: 0.1, ordinal: 1 },
    { id: "exhaust", role: "AIRFLOW",      label: "Exhaust", unit: "PERCENT", min: 0, max: 100, increment: 25, ordinal: 2 },
    { id: "drum",    role: "AGITATION",    label: "Drum",    unit: "RPM",     min: null, max: null, increment: 1, ordinal: 3 },
  ],
  sensors: [
    { id: "inletProbe", label: "Inlet probe", kind: "INLET_TEMP", unit: "CELSIUS" },
  ],
}
```

**This machine has no bead probe**, and nothing in the system needs it to. Its
profiles charge against `inletProbe`; the M10's charge against `beadProbe`; a
profile on this machine naming `beadProbe` fails configuration validation (§2)
rather than reading a probe that is not there.

Same coffee as Example A → **same abstract decision**: charge `STRONGER`, early
energy `STRONGER`.

> Machine: Hypothetical 5 kg gas drum · 5000 g profile · heuristic `generic-v1`
> **Final: charge STRONGER · early energy STRONGER**
> Charge → **198 °C at `inletProbe`** *(authored starting guess for this machine)*
> Early energy → gas **3.2 kPa**, exhaust **25**, drum **52 RPM** *(authored)*

**The decision transferred; not one number did.** 213 °C and 198 °C have no
arithmetic relationship, and they are not even the same measurement — one is a
bead probe, the other an inlet probe, which `ChargeTarget.sensorId` records.

### F · A machine choosing a different heuristic family

```ts
{
  name: "Hypothetical fluid-bed",
  heatingTraits: [{ type: "FLUID_BED" }, { type: "HOT_AIR" }],
  firstRoastHeuristicId: "fluid-bed-v1",        // opts OUT of generic-v1
}
```

> Machine: Hypothetical fluid-bed · 250 g profile · heuristic `fluid-bed-v1`
> This machine does not use the generic density/moisture bias rule. Its own
> family decides, and its plan records `heuristicId: "fluid-bed-v1"`.

**What E and F together prove:** reusing the generic heuristic is a machine's
*choice*, not an assumption baked into the system — and the numeric boundary
holds identically either way.

`fluid-bed-v1` is not built. The point is that the domain has somewhere correct
to put it.

**And a third option, which the seeded M2 and P12 take:**

```ts
{ name: "Kaleido M2 sample roaster", firstRoastHeuristicId: null }
```

> Machine: Kaleido M2 · no batch profile configured
> This machine has no first-roast rule configured. Roasts log normally; the app
> generates no plan for it.

E opts in, F opts into something else, and this opts out entirely. **All three
are configuration**, and none of them is a special case in the planning code —
`canGenerateFirstRoastPlan` (§4) is the single question asked.

### G · A machine with no drum channel

```ts
controlChannels: [
  { id: "element", role: "ENERGY_INPUT", label: "Element", unit: "PERCENT", min: 0, max: 100, increment: 1, ordinal: 1 },
  { id: "blower",  role: "AIRFLOW",      label: "Air",     unit: "PERCENT", min: 0, max: 100, increment: 1, ordinal: 2 },
]
```

```ts
{ stepId: "s1", stage: "Charge", atSeconds: 0, setpoints: [
    { channelId: "element", value: 70 },
    { channelId: "blower",  value: 85 },
] }
```

**No drum field is missing, because there is no drum field.** The run sheet
renders two columns; nothing in the plan, corrections or evidence code asks
about agitation.

The old `ControlStep { heat, air, drum }` would have forced a null drum onto
every row of every fluid-bed roast — a value reading *"not recorded"* when the
truth is *"does not exist"*. The same distinction we protected with `null` vs
`[]` for corrections.

### H · A machine with two energy inputs

```ts
controlChannels: [
  { id: "radiant",    role: "ENERGY_INPUT", label: "Radiant",    unit: "PERCENT", min: 0, max: 100, increment: 10, ordinal: 1 },
  { id: "convective", role: "ENERGY_INPUT", label: "Convective", unit: "PERCENT", min: 0, max: 100, increment: 10, ordinal: 2 },
  { id: "airflow",    role: "AIRFLOW",      label: "Air",        unit: "PERCENT", min: 0, max: 100, increment: 5,  ordinal: 3 },
]
```

A correction names its channel, needing no new schema:

```ts
{ kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s9", channelId: "convective", actualValue: 90 }
```

**No new fields, and no "primary element" concept.** A third element would need
no change either.

### I · An unknown future process

Input: **`"72 h xyz-pressure enzymatic fermentation"`**

```ts
{
  originalProcessText: "72 h xyz-pressure enzymatic fermentation",
  baseProcess: "UNKNOWN_OTHER",
  processingTraits: [
    { type: "EXTENDED_FERMENTATION", label: "72 h" },
    { type: "OTHER", label: "xyz-pressure enzymatic fermentation" },
  ],
}
```

The lot saves and roasts with **no schema change**, and the unknown trait
contributes nothing:

> `0` xyz-pressure enzymatic fermentation — no rule yet

**Unknown does not mean irrelevant.** It means no rule has been earned. If such
coffees later cluster on an outcome, a rule can be added deliberately and the
heuristic version incremented — and every earlier plan still explains itself,
because it recorded that its version ignored the trait.

---

## 9. Acceptance criteria

| # | Criterion | Met by |
|---|---|---|
| 1 | M10 representable, six profiles | §1, §2; sizes unchanged |
| 2 | Heat/air/drum are M10 channels | `ControlSetpoint.channelId` |
| 3 | Zero, one or several energy channels | Examples G, H |
| 4 | Profiles scoped to a machine | `MachineBatchProfile.machineId` |
| 5 | No numeric transfer between machines | §3; fixes the §0 bug |
| 6 | No numeric transfer between profiles | §3 — `MachineBatchProfile.id` |
| 7 | Decisions resolved differently per machine | Examples A vs E |
| 8 | New processes without schema change | Example I |
| 9 | Unknown traits cause no adjustment | Example I |
| 10 | Heuristic versioned | §6 |
| 11 | Plans retain inputs, decisions, machine config | §6 |
| 12 | Same-lot reference iteration strongest | §3 level 1 |
| 13 | New coffee gets a real recommendation | `first-roast-selection.md` §4b |
| 14 | New machine usable before history | Example E — authored profiles |
| 15 | No rule depends on `"Kaleido M10"` | Config and M10 UI only |
| 16 | A charge target names a sensor that exists, in matching units | §2 sensor validation |
| 17 | Only one resolution order, with early energy as a patch | §2 `resolvePlan()` |
| 18 | Cup goals move targets, never control steps | §2 `resolvePlan()` step 3 |
| 19 | A machine may log roasts without generating plans | §4; M2 and P12 |
| 20 | Profile identity is never inferred from `greenInGrams` | §3; legacy migration |
| 21 | Profile nominal batch size may shape a versioned batch-prior hypothesis | §2 batch-prior model |
| 22 | Batch-prior output cannot become `MACHINE_DEFAULT` without approval | §2, §5 |
| 23 | Batch-prior inputs/reasons and coffee-heuristic feature treatment are snapshotted separately | §6 |

---

## 10. Scope guard

**A domain-model refactor, not a platform build.** The first shipping machine is
the Kaleido M10 with six profiles, and the UI stays M10-optimised — it may say
*"800 g line"* while the domain means the M10's 800 g `MachineBatchProfile`.

Generic **now**: domain model, persistence, evidence boundaries, control
representation, corrections, heuristic output, process representation.

**Not** now: machine editors, channel configuration UI, screens for hypothetical
machines. Machines E–H exist to prove the model holds. They are not features.
