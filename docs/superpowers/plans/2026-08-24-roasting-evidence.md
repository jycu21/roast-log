# Roasting Evidence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Seventh revision, 2026-08-25. Architecture approved and frozen; regenerated
against it.**

> **Cold-start amendment, 2026-08-27:** the seventh revision is historical for
> completed work, but its requirement that all six M10 profiles seed with equal
> values is superseded. Cross-profile **empirical evidence** remains absolutely
> isolated. An uninitialised selected profile's `nominalBatchSizeG` may be used
> by versioned `m10-batch-prior-v1` to generate a labelled `STARTING_GUESS`
> profile. It receives no coffee features, is persisted once and never runs on
> reads or per-coffee planning. `generic-v1` remains the separate coffee policy.
> No numeric rule is approved by this amendment, and no profile value may change
> until the batch-prior contract and constants receive a separate implementation
> plan. The review candidate now lives in `docs/m10-batch-prior-v1.md`; its
> presence does not authorise implementation.

> **Responsibility amendment, 2026-08-27:** current implementation work freezes
> five layers: machine prior, coffee response, history, roast target and outcome
> learning. Development and ΔBT are roast-target intent; their existing flat
> profile serialization remains temporarily for historical compatibility and is
> accessed through an explicit adapter. Technical assessment, descriptive cup
> result and preference/target fit are independent records. Evidence eligibility
> is use-case-specific, and no new numeric threshold or defect rule is authorised.
> Batch-prior version adoption is explicit: pristine profiles may be replaced
> whole after review; used/calibrated profiles are never silently rebased or
> merged. The numeric M10 proposal remains review-only.

Every task body below uses `Machine`, `MachineBatchProfile`, channel-based
control steps and generic corrections. `BatchLine`, `BATCH_LINE_SIZES`,
`SEEDED_LINES`, global increments, `ControlStep { heat, air, drum }`,
`heat`/`air`/`drum` correction kinds, `SAME_FERMENTATION`, `UNSPECIFIED` and
advisory-only logic **do not appear in any task body**. There is one model.

**What the seventh revision settled**, all of it execution contract rather than
architecture:

1. **Display relevance ≠ vote eligibility, and eligibility is per axis.** Only
   `NEAREST_DENSITY` and `NEAREST_MOISTURE` grant a vote in `generic-v1`, and
   a physically selected lot must additionally share the target's **density
   band** to vote on charge, or its **moisture band** to vote on early energy —
   the bands `generic-v1` already has, so no new threshold is introduced. A
   vote reads a plan's *stored* bias, never one inferred backwards from an old
   temperature.
2. **The same-lot no-reference branch**, five outcomes, stated once. Branch 4
   is controlled iteration before cupping; branches 3 and 5 produce no plan and
   ask.
3. **One `resolvePlan()` order**, with early energy as a **patch** onto
   `baseSequence`, and cup goals moving **target windows only**.
   A step carries a structured **`StepTrigger`**, not a nullable `atSeconds` —
   sixteen of the M10's seventeen stages run on cues, and a saved plan must say
   what fired each one without consulting display code. **A phase owns how its
   own fraction resolves** (`MAILLARD` between sensor anchors, `DEVELOPMENT` as
   a duration after first crack), so the trigger carries no arithmetic. The
   **profile stores the relationship and the resolved plan snapshots the
   result**, with its inputs and the weakest of their sources: calibrating an
   anchor moves a NEW plan's cue and leaves every old one exactly as it was.
4. **`MachineSensor` defined**, with `kind` and `unit`, and a charge target
   validated against it.
5. **Legacy roasts get `machineBatchProfileId: null`**, never one guessed from
   `greenInGrams`.
6. **A machine may support no first-roast planning at all.** Availability is a
   configured profile plus a selected heuristic.

**Goal:** produce a specific, reasoned, executable plan for a coffee the app has
never seen; get more specific with every roast of *that* coffee; never present a
guess as a fact; never move a number between machines.

**Architecture**

```
Machine
    ↓ selected MachineBatchProfile      empirical identity boundary
    ↓ m10-batch-prior-v1                initialise uninitialised profile once
    ↓ persisted profile + generic-v1/v2 coffee decision; profile unchanged
    ↓ same-profile history              one vote per LOT, may correct either
    ↓ cup-goal adjustment               later-roast intentions only
    → immutable resolved profile/plan snapshot
```

**Same-lot history outranks the whole path.** Reference roast wins, its
*executed* sequence is copied, one accepted change applied, green rule not
re-run.

**Governing documents.** `docs/machine-model.md` — machines, profiles, channels,
corrections, portability. `docs/first-roast-selection.md` — the coffee
heuristic, process, selection. `docs/roasting-baseline.md` — where every number
came from. This plan implements all three and introduces no design of its own.

**Tech Stack:** React 19, TypeScript 6, Vite 8, TanStack Router, Apollo Client 4, GraphQL 16, graphql-codegen client preset, Tailwind v4, react-hook-form + Zod 4, Vitest + Testing Library + MSW, dependency-cruiser, oxlint.

## Global Constraints

- `pnpm verify` before every commit: lint → deps:check → typecheck → test → codegen:check → build.
- After changing `schema.graphql` or a `*.graphql.ts`, run `pnpm codegen` and commit `src/gql/`. Never hand-edit it.
- Import rules fail CI: `routes/` → features, entities, shared · `features/` → entities, shared, never another feature · `entities/` → shared only · only `features/*/graphql/` may touch `src/gql/`.
- The API owns derivation. Raw measurements stored; computable values are resolver fields.
- **Do not write "provenance"** in code, comments or UI. Say *where this came from*, *starting guess*, *measured on this roast*, *copied from batch N*.
- **`MachineBatchProfile.id` is the only numeric-evidence key.** Never infer it from `greenInGrams`; never compare on batch size alone.
- **No empirical number crosses a machine or a profile.** Not charge targets,
  setpoints, phase times, probe readings, ΔBT or weight loss. This does not ban a
  versioned machine policy from using an uninitialised profile's
  `nominalBatchSizeG` to generate a labelled batch-prior hypothesis. The prior
  receives no coffee features and `plannedBatchSizeG` is not a second size
  authority.
- **`heat`, `air`, `drum` are M10 channel configuration, never domain fields.** Steps carry `setpoints[]` keyed by `channelId`.
- **Corrections address `stepId`, never stage text.**
- **A client may never write `source: MACHINE_DEFAULT`.** Only `approveCalibration`.
- **Only explicit information contributes evidence.** Missing values and unknown traits contribute nothing and are never defaulted to a middle band.
- **No similarity score, no total ordering, no weights.** A shortlist of separately-defensible questions, each entry keeping *every* reason it qualified.
- **`null` and `[]` are different facts** for corrections: not-recorded versus confirmed-clean.
- **A value derived from a starting guess is still a starting guess.**
- **No rule may depend on the string `"Kaleido M10"`** outside M10 configuration and M10-specific UI.

## The six sources

`MACHINE_DEFAULT` · `STARTING_GUESS` · `COPIED_FROM_ROAST` · `MEASURED` ·
`ADJUSTED` · `CALCULATED`. Plus: a `CALCULATED` value inherits the weakest of
its inputs. UI shows sentences, never enum names.

---

## Phase 0 — Machines, profiles, and what gets chosen first

### Task 0: The number-source primitive

**Files:** Create `src/entities/roast/number-source.ts` + test.
**Produces:** `NumberSourceValue`, `NUMBER_SOURCE_LABEL`, `Sourced<T>`, `sourced()`, `weakestSource()`. Tasks 1–3g, 5, 12, 14 consume these.

- [ ] **Step 1: Write the failing test**

```ts
describe("number source", () => {
  it("says where a value came from in words, never enum names", () => {
    expect(NUMBER_SOURCE_LABEL.STARTING_GUESS)
      .toBe("Starting guess · not yet confirmed on this machine");
  });
  it("takes the weakest source when a value is worked out from others", () => {
    expect(weakestSource(["MEASURED", "STARTING_GUESS"])).toBe("STARTING_GUESS");
    expect(weakestSource(["MEASURED", "MACHINE_DEFAULT"])).toBe("CALCULATED");
  });
  it("keeps a value and its source together", () => {
    expect(sourced(211, "STARTING_GUESS")).toEqual({ value: 211, source: "STARTING_GUESS" });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/entities/roast/number-source.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the module**

```ts
/**
 * Where a number came from.
 *
 * Six kinds, because a value with no stated origin reads as a fact whether or
 * not it is one. The enum never reaches the screen — NUMBER_SOURCE_LABEL does.
 *
 * Sourced<T> keeps a value and its origin together. Separating them is how a
 * label rots: the number gets copied and the source stays behind. Every batch
 * profile field is a Sourced<T> so one profile can hold a calibrated dry end
 * beside an unconfirmed charge — calibration promotes one field at a time.
 */
export const NUMBER_SOURCES = ["MACHINE_DEFAULT", "STARTING_GUESS",
  "COPIED_FROM_ROAST", "MEASURED", "ADJUSTED", "CALCULATED"] as const;
export type NumberSourceValue = (typeof NUMBER_SOURCES)[number];

export const NUMBER_SOURCE_LABEL: Record<NumberSourceValue, string> = {
  MACHINE_DEFAULT: "Machine default",
  STARTING_GUESS: "Starting guess · not yet confirmed on this machine",
  COPIED_FROM_ROAST: "Copied from a past roast",
  MEASURED: "Measured on this roast",
  ADJUSTED: "Adjusted by hand",
  CALCULATED: "Worked out from your other numbers",
};

export interface Sourced<T> { value: T | null; source: NumberSourceValue }
export const sourced = <T>(value: T | null, source: NumberSourceValue): Sourced<T> =>
  ({ value, source });

/** The weakest label wins. A chain is only as good as its softest link. */
export const weakestSource = (s: readonly NumberSourceValue[]): NumberSourceValue =>
  s.includes("STARTING_GUESS") ? "STARTING_GUESS" : "CALCULATED";
```

- [ ] **Step 4: Run and commit**

```bash
pnpm vitest run src/entities/roast/number-source.test.ts
git add -A && git commit -m "Add the number-source primitive every value carries"
```

---

### Task 1: Machine — channels, sensors, and an optional heuristic

The Machine already exists as `Roaster`, already linked from `Roast`, already
seeded with three machines including a Probat P12 gas drum. Extend and rename.

**Files:** Create `src/entities/roast/machine.ts` + test. Modify `schema.graphql`, `src/test/seed.ts`, `src/test/db.ts`.
**Consumes:** `Sourced<T>` (Task 0).
**Produces:** `Machine`, `MachineControlChannel`, `MachineSensor`, `MachineTrait`, `ChannelRole`, `ChannelUnit`, `SensorKind`, `isReachable(channel, value)`, `assertValidChargeTarget()`, `canGenerateFirstRoastPlan()`, `M10_CONFIG`.

- [ ] **Step 1: Write the failing test**

```ts
describe("machine control channels", () => {
  it("validates a setpoint against the channel's own increment", () => {
    const heat = channel(M10_CONFIG, "heater");
    const air  = channel(M10_CONFIG, "airflow");
    expect(isReachable(heat, 45)).toBe(true);
    expect(isReachable(heat, 47)).toBe(false);
    // Airflow steps by 5, verified on the machine. 45 IS reachable.
    expect(isReachable(air, 45)).toBe(true);
    expect(isReachable(air, 47)).toBe(false);
  });

  it("configures the M10 as verified on the machine", () => {
    expect(channel(M10_CONFIG, "heater")).toMatchObject({ role: "ENERGY_INPUT", unit: "PERCENT", increment: 5 });
    expect(channel(M10_CONFIG, "airflow")).toMatchObject({ role: "AIRFLOW", unit: "PERCENT", increment: 5 });
    expect(channel(M10_CONFIG, "drum")).toMatchObject({ role: "AGITATION", unit: "RPM", increment: 10 });
  });

  it("leaves unverified drum limits null rather than inventing them", () => {
    expect(channel(M10_CONFIG, "drum").min).toBeNull();
    expect(channel(M10_CONFIG, "drum").max).toBeNull();
  });

  it("does not reject a value floating-point division cannot represent", () => {
    // 2.9 / 0.1 === 28.999999999999996, so exact equality rejects a real
    // setting. NOTE 3.2 / 0.1 lands exactly on 32 — the failure is sparse, so
    // this case must be CHOSEN. A guessed value passes either way and proves
    // nothing; verify by mutating the epsilon away and watching this go red.
    const gas = { id: "gas", unit: "KPA", min: 0, max: 5, increment: 0.1 };
    expect(isReachable(gas, 2.9)).toBe(true);
    expect(isReachable(gas, 2.95)).toBe(false);
  });

  it("stores a heating architecture nobody has named yet", () => {
    const t: MachineTrait = { type: "OTHER", label: "counter-rotating induction" };
    expect(() => assertValidTrait(t)).not.toThrow();
  });
});

describe("sensors", () => {
  it("gives the M10 exactly the one probe that has been verified", () => {
    expect(M10_CONFIG.sensors).toEqual([
      { id: "beadProbe", label: "Bead probe", kind: "BEAN_TEMP", unit: "CELSIUS" },
    ]);
  });

  it("rejects a charge target naming a sensor the machine does not have", () => {
    expect(() =>
      assertValidChargeTarget(M10_CONFIG, { sensorId: "inletProbe", value: 198, unit: "CELSIUS" }),
    ).toThrow(/inletProbe/);
  });

  it("rejects a charge target whose unit disagrees with its sensor", () => {
    expect(() =>
      assertValidChargeTarget(M10_CONFIG, { sensorId: "beadProbe", value: 411, unit: "OTHER" }),
    ).toThrow(/unit/i);
  });

  it("accepts a different machine reading a completely different sensor", () => {
    const gasDrum = { sensors: [{ id: "inletProbe", label: "Inlet probe", kind: "INLET_TEMP", unit: "CELSIUS" }] };
    expect(() =>
      assertValidChargeTarget(gasDrum, { sensorId: "inletProbe", value: 198, unit: "CELSIUS" }),
    ).not.toThrow();
  });
});

describe("first-roast planning is a capability, not an entitlement", () => {
  it("plans on the M10, which has a profile and a chosen rule", () => {
    expect(canGenerateFirstRoastPlan(M10_CONFIG, m10Profile800)).toBe(true);
  });

  it("does not plan on a machine with no heuristic configured", () => {
    expect(M2_CONFIG.firstRoastHeuristicId).toBeNull();
    expect(PROBAT_P12_CONFIG.firstRoastHeuristicId).toBeNull();
    expect(canGenerateFirstRoastPlan(M2_CONFIG, null)).toBe(false);
  });

  it("does not plan when a rule exists but no profile does", () => {
    expect(canGenerateFirstRoastPlan(M10_CONFIG, null)).toBe(false);
  });

  it("lets a profile pick a different family from its machine", () => {
    const p = { ...m10Profile800, firstRoastHeuristicId: "some-other-v1" };
    expect(effectiveHeuristicId(M10_CONFIG, p)).toBe("some-other-v1");
  });

  it("still logs roasts on a machine that cannot plan", () => {
    expect(M2_CONFIG.active).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/entities/roast/machine.test.ts` — FAIL, `M10_CONFIG` not exported.

- [ ] **Step 3: Write the machine module**

```ts
/**
 * A roasting machine. Extends what this repo has always called `Roaster`.
 *
 * heat/air/drum are NOT domain fields — they are three channels this particular
 * machine happens to expose. A fluid-bed roaster has no agitation channel and a
 * gas roaster measures energy in kPa; both must be representable without a
 * schema change. See docs/machine-model.md §2.
 */
export interface MachineControlChannel {
  id: string;               // stable key referenced by ControlSetpoint
  role: ChannelRole;        // ENERGY_INPUT | AIRFLOW | AGITATION | OTHER
  label: string;
  unit: ChannelUnit;        // PERCENT | RPM | KPA | CELSIUS | OTHER
  unitLabel?: string;
  min: number | null;       // null = not verified. Never invent a range.
  max: number | null;
  increment: number;
  ordinal: number;
}

/**
 * A channel is something you SET. A sensor is something you READ, and a charge
 * target is meaningless without knowing which one it read.
 *
 * `kind` carries the weight: it says what is being measured, which is what
 * makes two readings incomparable. `unit` is the weaker claim — bean and inlet
 * temperature are both °C and are still not the same quantity.
 */
export interface MachineSensor {
  id: string;
  label: string;
  kind: SensorKind;    // BEAN_TEMP | ENVIRONMENT_TEMP | INLET_TEMP | EXHAUST_TEMP
                       // | DRUM_TEMP | AMBIENT_TEMP | OTHER
  unit: ChannelUnit;
  unitLabel?: string;
}

/**
 * Traits are a LIST with an OTHER escape hatch, not one exclusive enum — the
 * M10 is genuinely electric AND direct-fire AND convective, and a single value
 * would lose two of the three.
 */
export interface MachineTrait { type: MachineTraitType; label?: string }

/**
 * The epsilon is not decoration. A 0.1 kPa gas channel gives
 * (2.9 - 0) / 0.1 === 28.999999999999996 in IEEE 754, and an exact test would
 * reject a setting the machine can actually produce.
 */
export const isReachable = (ch: MachineControlChannel, v: number | null): boolean => {
  if (v == null) return true;
  if (ch.min != null && v < ch.min) return false;
  if (ch.max != null && v > ch.max) return false;
  const steps = (v - (ch.min ?? 0)) / ch.increment;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
};

/**
 * A charge target pointing at a probe the machine does not have is a number
 * with no meaning — and it looks exactly like a number with one. Throw at
 * configuration time; never coerce to the first available sensor, and never
 * convert units, because a unit mismatch means one side was recorded wrongly
 * and quietly fixing it destroys the evidence that it happened.
 */
export const assertValidChargeTarget = (m: Machine, t: ChargeTarget): void => {
  const sensor = m.sensors.find((s) => s.id === t.sensorId);
  if (!sensor) throw new Error(`${m.name} has no sensor "${t.sensorId}"`);
  if (sensor.unit !== t.unit)
    throw new Error(`charge target unit ${t.unit} does not match sensor ${sensor.id} (${sensor.unit})`);
};

/**
 * Existing as a Machine is not a claim that the app can plan on it. Both halves
 * are required, and each fails for its own honest reason.
 *
 * `profile.firstRoastHeuristicId === null` means INHERIT, so a profile cannot
 * opt out while its machine opts in. No such case exists; if one arises, that
 * is a deliberate change to make, not a behaviour to discover by accident.
 */
export const effectiveHeuristicId = (m: Machine, p: MachineBatchProfile | null) =>
  p?.firstRoastHeuristicId ?? m.firstRoastHeuristicId;

export const canGenerateFirstRoastPlan = (m: Machine, p: MachineBatchProfile | null) =>
  p != null && effectiveHeuristicId(m, p) != null;
```

```ts
/**
 * The Kaleido M10, as VERIFIED ON THE MACHINE.
 *
 * These override published sources. An earlier revision used researched values
 * (airflow 10, drum percent) and concluded seven airflow values in the authored
 * sequence were unreachable. That was WRONG: airflow steps by 5 and every
 * existing value is valid. No airflow value was changed.
 *
 * Drum min/max are deliberately null — the unit and increment are known, the
 * range is not, and an invented range is the failure this project exists to
 * prevent. `sensors` has length one for the same reason.
 */
export const M10_CONFIG = {
  name: "Kaleido M10", manufacturer: "Kaleido", model: "Sniper M10",
  nominalCapacityMinG: 300, nominalCapacityMaxG: 1200,
  heatingTraits: [{ type: "ELECTRIC" }, { type: "DIRECT_FIRE" }, { type: "CONVECTIVE" }],
  firstRoastHeuristicId: "generic-v1",
  controlChannels: [
    { id: "heater",  role: "ENERGY_INPUT", label: "Heat", unit: "PERCENT", min: 0, max: 100, increment: 5,  ordinal: 1 },
    { id: "airflow", role: "AIRFLOW",      label: "Air",  unit: "PERCENT", min: 0, max: 100, increment: 5,  ordinal: 2 },
    { id: "drum",    role: "AGITATION",    label: "Drum", unit: "RPM",     min: null, max: null, increment: 10, ordinal: 3 },
  ],
  sensors: [
    { id: "beadProbe", label: "Bead probe", kind: "BEAN_TEMP", unit: "CELSIUS" },
  ],
} as const;

/**
 * The M2 and the P12 get a null heuristic because NOBODY HAS AUTHORED A PROFILE
 * OR CHOSEN A RULE FOR THEM — not because of anything about sample roasters or
 * gas drums. An M2 silently inheriting generic-v1 would resolve its biases
 * against numbers nobody has ever measured on an M2.
 *
 * Both stay active. Roasts log on them today and must keep logging.
 */
export const M2_CONFIG = { name: "Kaleido M2", firstRoastHeuristicId: null, active: true, /* … */ } as const;
export const PROBAT_P12_CONFIG = { name: "Probat P12", firstRoastHeuristicId: null, active: true, /* … */ } as const;
```

- [ ] **Step 4: Add the schema, keeping the legacy string**

```graphql
type Machine {
  id: ID!
  name: String!
  manufacturer: String!
  model: String!
  nominalCapacityMinG: Int!
  nominalCapacityMaxG: Int!
  heatingTraits: [MachineTrait!]!
  controlChannels: [MachineControlChannel!]!
  sensors: [MachineSensor!]!
  """
  NULL means this machine generates no first-roast plans. It still logs roasts.
  Auto-planning availability is a configured profile PLUS a selected heuristic —
  never the mere existence of a Machine row.
  """
  firstRoastHeuristicId: String
  """
  LEGACY free text, e.g. "Fluid-bed / drum hybrid". Display fallback only —
  never matching, control logic or heuristic choice. Remove or rename to an
  optional descriptive field once trait migration is proven.
  """
  legacyTypeText: String
  active: Boolean!
  roastCount: Int!
  lastUsedAt: DateTime
}

type MachineSensor {
  id: ID!
  label: String!
  kind: SensorKind!
  unit: ChannelUnit!
  unitLabel: String
}
```

Map the three seeded `Roaster.type` strings onto traits; keep the strings in
`legacyTypeText`.

- [ ] **Step 5: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Extend Roaster into Machine with channels, sensors and an optional heuristic"
```

---

### Task 2: Channel-based control steps and generic corrections

**Files:** Create `src/entities/roast/control-sequence.ts` + test. Modify `schema.graphql`.
**Consumes:** `MachineControlChannel` (Task 1).
**Produces:** `ControlStep`, `ControlSetpoint`, `RoastCorrection`, `applyCorrections()`.

- [ ] **Step 1: Write the failing test**

```ts
describe("control sequence", () => {
  it("expresses a machine with no agitation channel", () => {
    const step: ControlStep = { stepId: "s1", stage: "Charge", atSeconds: 0,
      setpoints: [{ channelId: "element", value: 70 }, { channelId: "blower", value: 85 }] };
    expect(step.setpoints).toHaveLength(2);   // no drum field exists to be null
  });

  it("expresses a machine with two energy inputs, with no new fields", () => {
    const step: ControlStep = { stepId: "s9", stage: "Dry end", atSeconds: null,
      setpoints: [
        { channelId: "radiant", value: 40 },
        { channelId: "convective", value: 80 },
        { channelId: "airflow", value: 45 },
      ] };
    expect(step.setpoints.filter((s) => s.channelId !== "airflow")).toHaveLength(2);
  });

  it("applies a timing correction by stepId, not by stage text", () => {
    const plan = [{ stepId: "s13", stage: "Approaching FC", atSeconds: 460, setpoints: [] }];
    const out = applyCorrections(plan, [{ kind: "STEP_TIMING_CHANGE", stepId: "s13", deltaSeconds: 20 }]);
    expect(out.sequence[0].atSeconds).toBe(480);
  });

  it("applies a setpoint correction to any channel", () => {
    const plan = [{ stepId: "s9", stage: "Dry end", atSeconds: null,
      setpoints: [{ channelId: "convective", value: 80 }] }];
    const out = applyCorrections(plan, [
      { kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s9", channelId: "convective", actualValue: 90 }]);
    expect(out.sequence[0].setpoints[0].value).toBe(90);
  });

  it("never materialises OTHER — it asks", () => {
    const out = applyCorrections([], [{ kind: "OTHER", note: "opened the door a crack" }]);
    expect(out.needsConfirmation).toHaveLength(1);
    expect(out.sequence).toEqual([]);
  });

  it("does not re-target a correction when a stage is renamed", () => {
    const plan = [{ stepId: "s13", stage: "Approaching first crack", atSeconds: 460, setpoints: [] }];
    const out = applyCorrections(plan, [{ kind: "STEP_TIMING_CHANGE", stepId: "s13", deltaSeconds: 20 }]);
    expect(out.sequence[0].atSeconds).toBe(480);   // stage text changed; stepId did not
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/entities/roast/control-sequence.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the module**

```ts
/**
 * A control step, machine-agnostic.
 *
 * Replaces { heat, air, drum }, which hard-coded one machine's channels and
 * would have forced a null drum onto every row of every fluid-bed roast — a
 * value reading "not recorded" when the truth is "does not exist".
 *
 * stepId is stable across edits. Corrections address it, NEVER the stage text,
 * so renaming a stage cannot silently re-target a historical correction.
 */
export interface ControlSetpoint { channelId: string; value: number | null }
export interface ControlStep {
  stepId: string; stage: string; atSeconds: number | null;
  setpoints: readonly ControlSetpoint[];
}

/**
 * A deliberate departure from the plan.
 *
 * Generic over channels: RAISE_HEAT / HOLD_AIR / CHANGED_DRUM are gone because
 * they baked in three channels. CHANNEL_SETPOINT_CHANGE expresses any change to
 * any channel on any machine, including one with two energy inputs or none.
 *
 * OTHER is never materialised — inferring what an unstructured note meant would
 * fabricate a sequence nobody ran.
 */
export type RoastCorrection =
  | { kind: "STEP_TIMING_CHANGE"; stepId: string; deltaSeconds: number }
  | { kind: "CHANNEL_SETPOINT_CHANGE"; stepId: string; channelId: string; actualValue: number }
  | { kind: "DROP_TIMING_CHANGE"; deltaSeconds: number }
  | { kind: "OTHER"; stepId?: string; note: string };
```

- [ ] **Step 4: Add the schema, with corrections nullable**

```graphql
  """
  Deviations from the plan's control sequence. THREE STATES, all distinct:
    null  — not recorded. Nobody was asked, or the roast predates the field.
    []    — the roaster confirmed the roast followed its plan.
    [...] — recorded deviations.
  Do NOT default to []. A missing answer is not a clean execution, and
  collapsing the two would file every historical roast as textbook — then feed
  those invented clean runs into the evidence that promotes machine defaults.
  """
  corrections: [RoastCorrection!]
```

- [ ] **Step 5: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Make control steps and corrections machine-generic"
```

---

### Task 3: MachineBatchProfile

**Files:** Create `src/entities/roast/batch-profile.ts` + test. Modify `schema.graphql`, `src/test/seed.ts`, `src/test/db.ts`.
**Consumes:** `Sourced<T>` (0), `M10_CONFIG` (1), `ControlStep` (2).
**Produces:** `MachineBatchProfile`, `ProfileControlStep`, `ProfileControlSequence`, `SequencePatch`, `StepTrigger`, `CalibrationTarget`, `calibrate()`, `adjust()`, `valueAt()`, `BIASES`, `BiasValue`, `authoredStartingProfiles(machine)`.

- [ ] **Step 1: Write the failing test**

```ts
describe("machine batch profiles", () => {
  it("gives the M10 its six configured profiles", () => {
    expect(authoredStartingProfiles(M10_CONFIG).map((p) => p.nominalBatchSizeG))
      .toEqual([500, 600, 700, 800, 900, 1000]);
  });

  it.todo("materialises each uninitialised profile through the approved m10-batch-prior-v1 contract");

  it("gives each profile its OWN sequence objects, not a shared one", () => {
    // Values may differ by versioned batch-prior policy. Ownership is still
    // absolute: calibrating the 500 g profile must not silently move 1000 g.
    const [a, b] = [profileAt(500), profileAt(1000)];
    expect(a.baseSequence).not.toBe(b.baseSequence);
    expect(a.baseSequence[0]).not.toBe(b.baseSequence[0]);
    expect(a.baseSequence[0]!.setpoints[0]).not.toBe(b.baseSequence[0]!.setpoints[0]);
  });

  it("marks every VALUE a starting guess, down to each setpoint", () => {
    const p = profileAt(800);
    expect(p.charge.STANDARD.source).toBe("STARTING_GUESS");
    expect(p.dryEndTempC.source).toBe("STARTING_GUESS");
    for (const step of p.baseSequence)
      for (const sp of step.setpoints) expect(sp.value.source).toBe("STARTING_GUESS");
  });

  it("lets one field be calibrated while its neighbours stay guesses", () => {
    const p = { ...profileAt(800), dryEndTempC: sourced(168, "MACHINE_DEFAULT") };
    expect(p.dryEndTempC.source).toBe("MACHINE_DEFAULT");
    expect(p.charge.STANDARD.source).toBe("STARTING_GUESS");
  });

  it("lets ONE SETPOINT be calibrated without relabelling the sequence", () => {
    // Six roasts supporting "heat 75 at s5" say nothing about "air 35 at s2".
    const p = calibrateSetpoint(profileAt(800), "s5", "heater", 75, "MACHINE_DEFAULT");
    expect(setpointOf(p, "s5", "heater")).toEqual({ value: 75, source: "MACHINE_DEFAULT" });
    expect(setpointOf(p, "s2", "airflow").source).toBe("STARTING_GUESS");
    expect(setpointOf(p, "s5", "airflow").source).toBe("STARTING_GUESS");
  });

  it("does not let a hand edit of one value claim the others were adjusted", () => {
    const p = adjustSetpoint(profileAt(800), "s5", "heater", 75);
    expect(setpointOf(p, "s5", "heater").source).toBe("ADJUSTED");
    expect(setpointOf(p, "s2", "heater").source).toBe("STARTING_GUESS");
  });

  it("ties a charge target to the sensor that measures it", () => {
    expect(profileAt(800).charge.STRONGER.value)
      .toEqual({ sensorId: "beadProbe", value: 213, unit: "CELSIUS" });
  });

  it("holds only settings this machine can accept", () => {
    for (const p of authoredStartingProfiles(M10_CONFIG))
      for (const step of p.baseSequence)
        for (const sp of step.setpoints)
          expect(isReachable(channel(M10_CONFIG, sp.channelId), sp.value.value)).toBe(true);
  });

  it("carries a base delta BT for cup-goal offsets to compose onto", () => {
    expect(profileAt(800).deltaBtC.value).not.toBeNull();
  });

  it("holds early energy as a patch, with STANDARD empty", () => {
    const p = profileAt(800);
    expect(p.earlyEnergy.STANDARD).toEqual({ setpointOverrides: [], triggerOverrides: [] });
    expect(p.earlyEnergy.GENTLER.setpointOverrides.length).toBeGreaterThan(0);
    expect(p.earlyEnergy.GENTLER.setpointOverrides[0]!.value.source).toBe("STARTING_GUESS");
  });

  it("never lets a patch name a step the base sequence does not have", () => {
    for (const p of authoredStartingProfiles(M10_CONFIG)) {
      const ids = new Set(p.baseSequence.map((st) => st.stepId));
      for (const bias of BIASES)
        for (const o of [...p.earlyEnergy[bias].setpointOverrides,
                         ...p.earlyEnergy[bias].triggerOverrides])
          expect(ids.has(o.stepId)).toBe(true);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/entities/roast/batch-profile.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the profile types**

```ts
/**
 * One machine's configuration at one nominal batch size.
 *
 * `id` is THE numeric-evidence key for the whole app. Profile identity is
 * recorded on the plan and never re-derived from greenInGrams — 598 g is a real
 * roast weight and belongs to the 600 g profile.
 *
 * Every value is a Sourced<T>: a profile routinely holds a calibrated dry end
 * beside an unconfirmed charge, and calibration promotes one field at a time.
 */
export interface MachineBatchProfile {
  id: string; machineId: string; nominalBatchSizeG: number; revision: number;
  charge: Record<BiasValue, Sourced<ChargeTarget>>;
  /**
   * EVERY NUMBER carries its own source, not the container.
   *
   * Sourced<ControlSequence> was too coarse. Change one setpoint from evidence
   * and the container-level label has only two moves, both false: ADJUSTED
   * claims the untouched values were adjusted too, STARTING_GUESS hides that
   * anything changed. Calibration is worse — approving one heater transition
   * would promote all seventeen steps to Machine default, most of them still
   * authored guesses, routing straight around the protection in Task 3b.
   */
  baseSequence: ProfileControlSequence;
  /**
   * A PATCH onto baseSequence, not an alternate sequence. STANDARD is empty.
   * Three full sequences would be identical from Maillard onward, so every
   * later edit would have to be made three times — and the first time someone
   * made it twice, the profile would encode a difference between biases nobody
   * intended and nobody could see. A patch cannot drift from its base because
   * it IS the difference.
   *
   * Each override carries its own source too, for the same reason.
   */
  earlyEnergy: Record<BiasValue, SequencePatch>;
  dryingSeconds: Sourced<Range>;
  maillardSeconds: Sourced<Range>;
  developmentSeconds: Sourced<Range>;
  /** Base that a cup goal's deltaBtOffsetC composes onto. Not optional. */
  deltaBtC: Sourced<Range>;
  turningPointSeconds: Sourced<number>;
  turningPointTempC: Sourced<number>;
  dryEndTempC: Sourced<number>;
  firstCrackTempC: Sourced<number>;
  firstRoastHeuristicId: string | null;   // overrides the machine default
}

/**
 * A charge target with the measurement it belongs to.
 *
 * A bare 211 loses what it means. 213 °C on an M10 bead probe is not 213 °C on
 * another machine's inlet probe, and storing both as plain numbers invites the
 * comparison the whole architecture forbids.
 */
export interface ChargeTarget { sensorId: string; value: number; unit: ChannelUnit }

/**
 * A first-roast decision. NOT a measured property of the coffee.
 * The heuristic returns one of these; the profile turns it into numbers.
 */
export const BIASES = ["GENTLER", "STANDARD", "STRONGER"] as const;
export type BiasValue = (typeof BIASES)[number];
```

- [ ] **Step 4: Write the authored starting profiles**

```ts
/**
 * What each profile holds before anyone has roasted at that size.
 *
 * SUPERSEDED 2026-08-27. The original implementation used equal fixtures.
 * Replacement profiles are generated only through reviewed
 * `m10-batch-prior-v1`, which may use profile.nominalBatchSizeG but may not
 * consume coffee features or empirical numbers from another profile.
 *
 * Charge seeds from the authored 209/211/213 ladder against the bead probe.
 * earlyEnergy.STANDARD is the EMPTY patch — baseSequence already is the
 * standard. GENTLER overrides the early heater setpoints one increment down;
 * STRONGER cannot go one up (baseSequence already peaks at 100) so it moves the
 * step-down later with a timing override. That ceiling is a real machine
 * property, and these two patches are the weakest guesses in the profile —
 * first thing to replace from real roasts.
 *
 * Every generated number is STARTING_GUESS. Nothing becomes a machine default
 * without the protected calibration action.
 */
export function authoredStartingProfiles(machine: Machine): MachineBatchProfile[]
```

- [ ] **Step 5: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Add MachineBatchProfile with per-field sources and typed charge targets"
```

---

### Task 3b: Persistence and the protected calibration path

**Files:** Modify `schema.graphql`, `src/test/seed.ts`, `src/test/db.ts`, `src/test/handlers/roasts.ts`.
**Produces:** `machineBatchProfiles` query, `updateMachineBatchProfile`, `approveCalibration`.

- [ ] **Step 1: Write the failing test**

```ts
  it("refuses a client-supplied MACHINE_DEFAULT", async () => {
    // "Machine default" is a claim about the machine. A generic profile update
    // must not be able to assert it.
    await expect(mutate(`updateMachineBatchProfile(input: {
      profileId: "m10-800", field: DRY_END_TEMP_C, value: 168, source: MACHINE_DEFAULT
    }) { id }`)).rejects.toThrow(/only approveCalibration/i);
  });

  it("labels an ordinary hand edit as adjusted", async () => {
    const p = await mutate(`updateMachineBatchProfile(input: {
      profileId: "m10-800", field: DRY_END_TEMP_C, value: 168 }) { dryEndTempC { value source } }`);
    expect(p.dryEndTempC).toEqual({ value: 168, source: "ADJUSTED" });
  });

  it("promotes only through calibration approval, recording what was reviewed", async () => {
    const p = await mutate(`approveCalibration(input: {
      profileId: "m10-800", revision: 1, field: DRY_END_TEMP_C, proposedValue: 168,
      evidenceReviewed: { measurement: DRY_END_TEMP_C, n: 8, distinctLots: 3,
                          values: [166,167,168,168,169] }
    }) { dryEndTempC { value source } revision }`);
    expect(p.dryEndTempC.source).toBe("MACHINE_DEFAULT");
    expect(p.revision).toBe(2);
  });

  it("rejects an approval against a stale revision", async () => {
    await expect(approveAt("m10-800", 1)).rejects.toThrow(/revision/i);
  });

  it("writes nothing when the evidence threshold is crossed", async () => {
    await logSixRoastsAcrossTwoLotsAt("m10-800");
    expect((await profile("m10-800")).dryEndTempC.source).toBe("STARTING_GUESS");
  });

  it("leaves saved plans untouched when their profile later changes", async () => {
    const plan = await savePlanAt("m10-800");
    const before = plan.resolvedSequence;
    await approveAt("m10-800", plan.profileRevision);
    expect((await refetchPlan(plan.id)).resolvedSequence).toEqual(before);
  });

  it("keeps every other profile untouched", async () => {
    await approveAt("m10-800", 1);
    expect((await profile("m10-700")).dryEndTempC.source).toBe("STARTING_GUESS");
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/test/mock-api.test.ts -t "calibration"` — FAIL, unknown field.

- [ ] **Step 3: Add the schema**

```graphql
"""
Apply an approved calibration to ONE field of ONE profile.

The only path to MACHINE_DEFAULT. Reaching the evidence threshold exposes the
review and writes nothing — approval is a person, every time. `revision` makes
the write optimistic: an approval against a profile that has since moved is
rejected rather than silently overwriting.
"""
approveCalibration(input: ApproveCalibrationInput!): MachineBatchProfile!

input ApproveCalibrationInput {
  profileId: ID!
  revision: Int!
  field: ProfileField!
  proposedValue: JSON!
  "What the roaster was shown when they approved. Stored with the change."
  evidenceReviewed: EvidenceReviewInput!
}
```

`updateMachineBatchProfile` accepts no `source` and always writes `ADJUSTED`.

- [ ] **Step 4: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Persist batch profiles behind a protected calibration path"
```

---

### Task 3c: Quick entry asks machine, then batch profile

**Files:** Modify `src/features/roasts/components/quick-entry/quick-entry.tsx`, `schema.graphql`. Test: `plan-step.test.tsx`.

- [ ] **Step 1: Write the failing test**

```ts
  it("asks for machine and batch profile before anything else", async () => {
    renderQuickEntry(); await openPlanStep();
    expect(screen.getByRole("group", { name: /machine/i })).toBeVisible();
    expect(screen.getByRole("radio", { name: "800 g" })).toBeVisible();
  });

  it("matches evidence to the chosen profile, not a hardcoded 600 g", async () => {
    const { user } = renderQuickEntry(); await openPlanStep();
    await user.click(screen.getByRole("radio", { name: "900 g" }));
    expect(lastEvidenceVariables()).toMatchObject({ machineBatchProfileId: "m10-900" });
  });

  it("offers only profiles belonging to the selected machine", async () => {
    const { user } = renderQuickEntry(); await openPlanStep();
    await user.selectOptions(screen.getByLabelText(/machine/i), "roaster-3"); // Probat P12
    expect(screen.queryByRole("radio", { name: "800 g" })).toBeNull();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/components/quick-entry` — FAIL, no such group.

- [ ] **Step 3: Persist the key on the plan**

```graphql
  "Which MachineBatchProfile this plan targets. THE evidence key — never
   inferred later from greenInGrams."
  machineBatchProfileId: ID!
  "Snapshot: the profile revision this plan was built from."
  profileRevision: Int!
```

- [ ] **Step 4: Drive the query from the selection**

```tsx
  // Was hardcoded batchSizeGrams: 600 with a comment that the seeded roasts are
  // 600 g. True of demo data, not of this roaster — so planning a 900 g roast
  // was shown 600 g evidence, under a boundary that exists to prevent exactly
  // that. Ask for the input rather than hiding the panel.
  const evidenceQuery = useQuery(ObservedMeasurementQuery, {
    skip: profileId == null,
    variables: { machineBatchProfileId: profileId, cupGoal, excludeRoastId: null },
  });
```

- [ ] **Step 5: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Ask for machine and batch profile first, and match evidence to it"
```

---

### Task 3d: The green-property rule, `generic-v1`

**Files:** Create `src/features/roasts/lib/first-roast-rule.ts` + test.
**Produces:** `greenPropertyChoice()` → `{ chargeBias, earlyEnergyBias, chargeRows, earlyEnergyRows, context, featuresUsed, featuresIgnored, heuristicId, heuristicVersion }`, plus `densityBand()`, `moistureBand()`, `DENSITY_BANDS`, `MOISTURE_BANDS` — exported because Task 3e reuses them as the relevance boundary.

Every case is worked in `first-roast-selection.md` §4b.

- [ ] **Step 1: Write the failing test**

```ts
  it("sends a dense high-moisture coffee stronger on both", () => {
    const out = greenPropertyChoice({ density: 845, moisture: 11.4, base: "WASHED", traits: [] });
    expect(out.chargeBias).toBe("STRONGER");
    expect(out.earlyEnergyBias).toBe("STRONGER");
  });

  it("lets moisture raise early energy without raising charge", () => {
    const out = greenPropertyChoice({ density: 790, moisture: 11.6, base: "WASHED", traits: [] });
    expect(out.chargeBias).toBe("STANDARD");
    expect(out.earlyEnergyBias).toBe("STRONGER");
  });

  it("does NOT let process move a number in v1", () => {
    // An earlier draft stepped charge down for naturals on the rationale that
    // "a natural's sugars scorch easily" — plausible folklore stated as an
    // established machine rule, which nothing here has earned.
    const washed  = greenPropertyChoice({ density: 720, moisture: 10.2, base: "WASHED",  traits: [] });
    const natural = greenPropertyChoice({ density: 720, moisture: 10.2, base: "NATURAL", traits: [] });
    expect(natural.chargeBias).toBe(washed.chargeBias);
    expect(natural.chargeRows.find((r) => r.signal === "Base process")?.step).toBe(0);
  });

  it("shows process and traits as neutral context, claiming nothing", () => {
    // "Natural — watch for scorching" is the same unearned claim, merely
    // demoted to advice: it still tells the roaster the app knows something it
    // does not. State what was recorded and what was done with it. Stop there.
    const out = greenPropertyChoice({ density: 800, moisture: 10.5, base: "NATURAL",
      traits: [{ type: "ANAEROBIC" }] });
    expect(out.context).toEqual([
      "Natural process — shown as context; no automatic adjustment in generic-v1.",
      "Anaerobic — no rule yet",
    ]);
    expect(JSON.stringify(out)).not.toMatch(/scorch/i);
  });

  it("treats a missing property as contributing nothing, not as mid-band", () => {
    const out = greenPropertyChoice({ density: null, moisture: 11.4, base: "WASHED", traits: [] });
    expect(out.chargeRows.find((r) => r.signal === "Density")?.detail).toBe("not recorded");
    expect(out.chargeBias).toBe("STANDARD");
  });

  it("exposes its bands, because the history correction reuses them", () => {
    // Task 3e gates voting on band equality. Reusing THESE bands rather than
    // authoring a relevance threshold means replacing them replaces both, in
    // one edit — the two cannot drift apart.
    expect(densityBand(845)).toBe("HIGH");
    expect(densityBand(806)).toBe("MID");
    expect(densityBand(700)).toBe("LOW");
    expect(moistureBand(11.4)).toBe("HIGH");
    expect(moistureBand(10.2)).toBe("MID");
    expect(moistureBand(9.5)).toBe("LOW");
    expect(densityBand(null)).toBeNull();          // a missing value is not a band
    expect(moistureBand(null)).toBeNull();
  });

  it("puts the band edges exactly where the table says", () => {
    expect(densityBand(750)).toBe("MID");          // 750-820 inclusive
    expect(densityBand(820)).toBe("MID");
    expect(densityBand(820.1)).toBe("HIGH");
    expect(moistureBand(10.0)).toBe("MID");        // 10.0-11.0 inclusive
    expect(moistureBand(11.0)).toBe("MID");
    expect(moistureBand(11.01)).toBe("HIGH");
  });

  it("records what it used, what it ignored, and its version", () => {
    const out = greenPropertyChoice({ density: 845, moisture: 11.4, base: "WASHED", traits: [],
      extra: [{ key: "waterActivity", value: 0.54 }] });
    expect(out.heuristicId).toBe("generic-v1");
    expect(out.featuresIgnored).toContain("waterActivity");
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/first-roast-rule.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the rule**

```ts
/**
 * First-roast decision, generic-v1. AUTHORED COLD-START POLICY, NOT PHYSICS.
 *
 * v1 is deliberately narrow: only the two measurements we actually trust move a
 * number.
 *   density  → charge bias
 *   moisture → early-energy bias
 *   base process and processing traits → CAUTION CONTEXT ONLY, no step
 *   missing values → contribute nothing, never treated as mid-band
 *
 * The bands (<750 / 750–820 / >820 g/L, <10 / 10–11 / >11 %) are a starting
 * partition placed near the middle of the common specialty range so the app can
 * decide at all. They are NOT established, and real roasts should overturn them.
 *
 * Every row is returned, including zero-step rows — the sum is a sum of
 * DISPLAYED rows, which is what keeps this from being a hidden score. Each
 * signal is worth exactly one step or nothing, and the clamp is stated.
 *
 * featuresUsed / featuresIgnored are recorded so a later review can ask whether
 * the density rule actually predicted good roasts.
 */
export function greenPropertyChoice(f: GreenCoffeeFeatures): FirstRoastChoice
```

- [ ] **Step 4: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Choose first-roast biases from density and moisture (generic-v1)"
```

---

### Task 3e: History correction — physically selected lots only, one vote each

Three gates, and they are often collapsed into one. **Reaching the shortlist**
is about being worth looking at. **Being physically selected** is about having
contributed a measurement. **Being eligible for a particular bias** is about
having contributed *the measurement that bias reads*.

`generic-v1` says density decides charge and moisture decides early energy
(Task 3d). So a lot that is nearest by moisture has demonstrated nothing about
charge, and letting it correct charge would recombine the two axes the
heuristic deliberately separated.

**And "nearest" is not "near".** In a sparse database the nearest coffee by
density may be 200 g/L away and still be the nearest. The band gate below
handles both problems with the bands `generic-v1` already owns — **no new
threshold is introduced.**

**Files:** Create `src/features/roasts/lib/history-correction.ts` + test. Modify `schema.graphql` for `RoastPlan.finalChargeBias` / `finalEarlyEnergyBias`.
**Consumes:** the shortlist and its `reasons[]` (Task 10); `densityBand()` and `moistureBand()` **imported from `generic-v1`** (3d) — never re-declared here.
**Produces:** `VOTING_REASONS_GENERIC_V1`, `isEligibleFor()`, `correctFromHistory()` returning `chargeVotes` and `earlyEnergyVotes` separately.

- [ ] **Step 1: Write the failing test**

```ts
const VOTING_REASONS = ["NEAREST_DENSITY", "NEAREST_MOISTURE"];

// target 845 g/L -> density HIGH, 11.4% -> moisture HIGH
const target = { densityGramsPerLitre: 845, moisturePct: 11.4 };

describe("eligibility is decided per axis, on the measurement that axis reads", () => {
  it("does not let a moisture-selected lot correct charge from a different density band", () => {
    // Example B. Guatemala is the nearest by moisture and shares the moisture
    // band, so it speaks to early energy. Its density is a band away, so its
    // charge result is a result for a different kind of coffee.
    const guatemala = { lotId: "l2", batch: "C", densityGramsPerLitre: 806, moisturePct: 11.2,
      finalChargeBias: "STANDARD", finalEarlyEnergyBias: "STANDARD",
      isReference: true, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] };
    const out = correctFromHistory({ target, green: { chargeBias: "STRONGER" }, relevant: [guatemala] });
    expect(out.chargeVotes).toEqual([]);
    expect(out.earlyEnergyVotes.map((v) => v.lotId)).toEqual(["l2"]);
    expect(out.displayed[0].chargeVoteBlockedBecause).toMatch(/density band/i);
  });

  it("does not let a density-selected lot correct early energy from a different moisture band", () => {
    const colombia = { lotId: "l1", batch: "A", densityGramsPerLitre: 876, moisturePct: 10.2,
      finalChargeBias: "STANDARD", finalEarlyEnergyBias: "STANDARD",
      isReference: true, verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] };
    const out = correctFromHistory({ target, green: { chargeBias: "STRONGER" }, relevant: [colombia] });
    expect(out.chargeVotes.map((v) => v.lotId)).toEqual(["l1"]);
    expect(out.earlyEnergyVotes).toEqual([]);
  });

  it("reproduces Example B exactly: one voice per axis, so neither corrects", () => {
    const out = correctFromHistory({ target,
      green: { chargeBias: "STRONGER", earlyEnergyBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", densityGramsPerLitre: 876, moisturePct: 10.2,
        finalChargeBias: "STANDARD", finalEarlyEnergyBias: "STANDARD",
        isReference: true, verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", densityGramsPerLitre: 806, moisturePct: 11.2,
        finalChargeBias: "STANDARD", finalEarlyEnergyBias: "STANDARD",
        isReference: true, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
      { lotId: "l3", batch: "K", densityGramsPerLitre: 700, moisturePct: 9.5,
        finalChargeBias: "STANDARD", finalEarlyEnergyBias: "STANDARD",
        isReference: true, verdict: "APPROVED", reasons: ["SAME_BASE_PROCESS"] },
    ]});
    expect(out.chargeVotes).toHaveLength(1);
    expect(out.earlyEnergyVotes).toHaveLength(1);
    expect(out.corrected).toEqual([]);
    expect(out.chargeBias).toBe("STRONGER");
    expect(out.earlyEnergyBias).toBe("STRONGER");
    // A single combined vote would have counted l1 and l2 as two agreeing lots
    // and moved charge to STANDARD, on the strength of one coffee that has
    // never demonstrated anything about charge.
  });

  it("records WHY each vote was eligible for that axis, not just its reasons", () => {
    // "Rwanda · nearest by moisture · voted STANDARD on charge" reads like a bug
    // years later. The eligibility basis is what makes it checkable — including
    // after generic-v2 moves the bands, because the version is recorded too.
    const out = correctFromHistory({ target, green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "rwa", batch: "17", densityGramsPerLitre: 825, moisturePct: 11.5,
        finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.chargeVotes[0]).toMatchObject({
      lotId: "rwa",
      axis: "charge",
      bias: "STANDARD",
      shortlistReasons: ["NEAREST_MOISTURE"],
      eligibility: {
        measurement: "density",
        candidateValue: 825,
        targetValue: 845,
        band: "HIGH",
        heuristicId: "generic-v1",
        heuristicVersion: expect.any(String),
      },
    });
  });

  it("reproduces Example B2: two lots in the target's density band do correct it", () => {
    const out = correctFromHistory({ target, green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "eth", batch: "14", densityGramsPerLitre: 858, moisturePct: 11.9,
        finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "rwa", batch: "17", densityGramsPerLitre: 825, moisturePct: 11.5,
        finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.chargeVotes.map((v) => v.lotId)).toEqual(["eth", "rwa"]);
    expect(out.chargeBias).toBe("STANDARD");
    // Rwanda reached the shortlist on MOISTURE and voted on CHARGE. Correct:
    // eligibility asks whether its DENSITY is comparable, and it is.
  });

  it("lets one lot vote on charge and a different one on early energy", () => {
    const out = correctFromHistory({ target,
      green: { chargeBias: "STRONGER", earlyEnergyBias: "STRONGER" }, relevant: exampleBPlusTwoMore });
    expect(out.chargeVotes.map((v) => v.lotId)).not.toEqual(out.earlyEnergyVotes.map((v) => v.lotId));
  });

  it("gives no vote on an axis whose measurement the candidate never recorded", () => {
    const out = correctFromHistory({ target, green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", densityGramsPerLitre: null, moisturePct: 11.3,
        finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.chargeVotes).toEqual([]);            // no density -> no band -> no charge vote
  });

  it("gives no vote on an axis whose measurement the TARGET never recorded", () => {
    const out = correctFromHistory({ target: { densityGramsPerLitre: null, moisturePct: 11.4 },
      green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", densityGramsPerLitre: 876, moisturePct: 11.3,
        finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.chargeVotes).toEqual([]);
  });

  it("uses the SAME band edges as the green rule, not a copy of them", () => {
    // 820 is MID and 820.1 is HIGH in both places, because there is one source.
    expect(densityBand(820)).toBe("MID");
    const out = correctFromHistory({ target: { densityGramsPerLitre: 820, moisturePct: 11.4 },
      green: { chargeBias: "STANDARD" }, relevant: [
      { lotId: "l1", batch: "A", densityGramsPerLitre: 821, moisturePct: 11.4,
        finalChargeBias: "GENTLER", isReference: true, verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
    ]});
    expect(out.chargeVotes).toEqual([]);            // 820 MID vs 821 HIGH
  });
});

describe("who is allowed to vote", () => {
  it("does NOT let a lot vote for sharing a base process", () => {
    // The whole point. This lot has a reference roast, is unambiguous, AND
    // agrees — and it still casts no vote, because the only reason it is on
    // the list is that a human typed "Washed" on both lots. Not a measurement.
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["SAME_BASE_PROCESS"] },
    ]});
    expect(out.votes.map((v) => v.lotId)).toEqual(["l1"]);
    expect(out.corrected).toEqual([]);              // one vote is not two
    expect(out.chargeBias).toBe("STRONGER");
    expect(out.displayed.find((d) => d.lotId === "l2").voteBlockedBecause)
      .toMatch(/no measured basis/i);
  });

  it("does NOT let a lot vote for sharing a processing trait", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["SHARED_PROCESSING_TRAITS"] },
    ]});
    expect(out.votes).toHaveLength(1);
  });

  it("lets nearest-by-moisture vote on its own", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["NEAREST_MOISTURE", "SAME_BASE_PROCESS"] },
    ]});
    expect(out.votes.map((v) => v.lotId)).toEqual(["l1", "l2"]);
    expect(out.chargeBias).toBe("STANDARD");        // Example B
  });

  it("still SHOWS the lots that cannot vote, with their reasons intact", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l2", batch: "C", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["SAME_BASE_PROCESS", "SHARED_PROCESSING_TRAITS"] },
    ]});
    expect(out.displayed).toHaveLength(1);
    expect(out.displayed[0].reasons).toEqual(["SAME_BASE_PROCESS", "SHARED_PROCESSING_TRAITS"]);
  });
});

describe("where a vote's value comes from", () => {
  it("reads the bias the plan RECORDED, never the temperature it charged at", () => {
    // 211 °C tells you nothing on its own: which profile revision was in force,
    // which sensor, and whether a human adjusted it by hand are all unknown.
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "GENTLER", chargeTempC: 213,
        isReference: true, verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", finalChargeBias: "GENTLER", chargeTempC: 213,
        isReference: true, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.chargeBias).toBe("GENTLER");         // not STRONGER, despite 213
  });

  it("gives no vote to a roast whose plan stored no bias", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: null, isReference: true, verdict: "APPROVED",
        reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.votes.map((v) => v.lotId)).toEqual(["l2"]);
    expect(out.displayed.find((d) => d.lotId === "l1").voteBlockedBecause)
      .toMatch(/no recorded (bias|decision)/i);
  });
});

describe("one lot, one vote", () => {
  it("requires two DISTINCT lots, not two roasts of one coffee", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", isReference: true,  verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l1", batch: "B", finalChargeBias: "STANDARD", isReference: false, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.chargeBias).toBe("STRONGER");
    expect(out.corrected).toEqual([]);
  });

  it("counts a lot once even when both physical questions selected it", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED",
        reasons: ["NEAREST_DENSITY", "NEAREST_MOISTURE", "SAME_BASE_PROCESS"] },
    ]});
    expect(out.votes).toHaveLength(1);
    expect(out.corrected).toEqual([]);   // and so no correction is possible
  });

  it("prefers a lot's reference roast as its representative", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", isReference: true,  verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l1", batch: "B", finalChargeBias: "STRONGER", isReference: false, verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", finalChargeBias: "STANDARD", isReference: false, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.votes.find((v) => v.lotId === "l1")?.batch).toBe("A");
    expect(out.chargeBias).toBe("STANDARD");
  });

  it("abstains for a lot with several approved roasts and no reference", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l1", batch: "B", finalChargeBias: "STANDARD", verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", finalChargeBias: "STANDARD", verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.votes.map((v) => v.lotId)).toEqual(["l2"]);
    expect(out.corrected).toEqual([]);
  });

  it("keeps the green choice when the two eligible lots disagree", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", isReference: true, verdict: "APPROVED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "C", finalChargeBias: "STRONGER", isReference: true, verdict: "APPROVED", reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.corrected).toEqual([]);
    expect(out.reason).toMatch(/disagree/i);
  });

  it("ignores unjudged and rejected roasts", () => {
    const out = correctFromHistory({ green: { chargeBias: "STRONGER" }, relevant: [
      { lotId: "l1", batch: "A", finalChargeBias: "STANDARD", verdict: "NOT_YET_CUPPED", reasons: ["NEAREST_DENSITY"] },
      { lotId: "l2", batch: "B", finalChargeBias: "STANDARD", verdict: "REJECTED",       reasons: ["NEAREST_MOISTURE"] },
    ]});
    expect(out.votes).toEqual([]);
  });

  it("corrects charge and early energy independently, and averages nothing", () => {
    const out = correctFromHistory({
      green: { chargeBias: "STRONGER", earlyEnergyBias: "STANDARD" },
      relevant: twoEligibleLotsStandardCharge });
    expect(out.corrected).toEqual(["charge"]);
    expect(out).not.toHaveProperty("chargeTempC");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/history-correction.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the correction**

```ts
/**
 * Which shortlist reasons grant a vote in generic-v1.
 *
 * Only the questions that compare MEASUREMENTS. generic-v1 moves a decision on
 * density and moisture, so letting a process match correct that decision would
 * smuggle in through the back door exactly the process rule the heuristic
 * refused to admit through the front.
 *
 * The set belongs to the HEURISTIC, which is why the heuristic is versioned. A
 * future family that genuinely reads process may declare a different set.
 */
export const VOTING_REASONS_GENERIC_V1 = ["NEAREST_DENSITY", "NEAREST_MOISTURE"] as const;

/**
 * Being physically selected is NECESSARY AND NOT SUFFICIENT. Eligibility is
 * decided PER AXIS, on the measurement that axis actually reads:
 *
 *   charge        <- density   -> same DENSITY band as the target
 *   early energy  <- moisture  -> same MOISTURE band as the target
 *
 * Two problems, one gate. First, a lot nearest by moisture has demonstrated
 * nothing about charge, and letting it correct charge recombines the two axes
 * generic-v1 deliberately separated — invisibly, under cover of "moisture is a
 * real measurement". Second, NEAREST IS NOT NEAR: in a sparse database the
 * nearest coffee by density may be 200 g/L away and still be the nearest.
 *
 * THE BANDS ARE THE GREEN RULE'S OWN (Task 3d) and are imported, not copied.
 * They are already the boundary at which generic-v1 decides two coffees warrant
 * the same treatment, so a lot outside the target's band is one the rule would
 * have given a DIFFERENT bias — its result is not evidence about this coffee.
 * Importing rather than duplicating means replacing the bands later replaces
 * the relevance boundary in the same edit; the two cannot drift apart.
 *
 * A MISSING MEASUREMENT IS NOT A BAND. No density on either side means no
 * charge vote, however near the lot is on moisture.
 *
 * GENERIC-V1 PRODUCT POLICY, NOT SCIENTIFIC PROOF. The band edges are authored
 * and so is the decision to reuse them here. A future heuristic version may
 * replace both from accumulated roast evidence — which is why every decision
 * records its version and its inputs.
 */
export const isEligibleFor = (
  axis: "charge" | "earlyEnergy",
  target: GreenCoffeeFeatures,
  candidate: ShortlistEntry,
): boolean => {
  if (!candidate.reasons.some((r) => VOTING_REASONS_GENERIC_V1.includes(r))) return false;
  const band = axis === "charge" ? densityBand : moistureBand;
  const t = axis === "charge" ? target.densityGramsPerLitre : target.moisturePct;
  const c = axis === "charge" ? candidate.densityGramsPerLitre : candidate.moisturePct;
  const tb = band(t);
  return tb != null && tb === band(c);
};

/**
 * Correct the green-rule choice from what succeeded on THIS batch profile.
 *
 * ELIGIBILITY, then ONE VOTE PER LOT, then agreement. In that order, and
 * SEPARATELY FOR EACH AXIS — the two run over different eligible sets and may
 * reach different answers.
 *
 * Eligible for an axis: isEligibleFor(axis, target, entry) above. Entries that
 * fail are still DISPLAYED, with every reason they qualified on and a plain
 * sentence per axis saying why they do not vote on it.
 *
 * Representative per lot: its reference roast; else its single approved roast;
 * else it abstains (several approved, no reference = ambiguous). Rejected and
 * unjudged never vote.
 *
 * A vote IS the representative plan's stored finalChargeBias /
 * finalEarlyEnergyBias. Never inferred backwards from chargeTempC: that would
 * need the profile revision in force, the sensor it read, and confidence that
 * nobody adjusted it by hand — and it produces a confident answer when any of
 * those is false. A plan with no stored bias casts no vote.
 *
 * Agreement, applied to each axis over ITS OWN eligible set: at least TWO
 * DISTINCT greenLotIds, unanimous, differing from the green choice. PRODUCT
 * POLICY, not statistical proof. Otherwise that axis keeps the green choice.
 *
 * A lot may therefore vote on charge only, on early energy only, on both, or
 * on neither, depending entirely on its own measurements. All four are
 * ordinary.
 *
 * A CONSEQUENCE WORTH KNOWING WHILE READING THIS: NEAREST_DENSITY selects one
 * coffee and NEAREST_MOISTURE selects one, so at most TWO lots are ever
 * physically selected — and each axis then keeps only those in its own band,
 * often leaving one or none. Automatic correction is uncommon by construction.
 * That is the intended trade: rare and always explainable in one sentence, over
 * frequent and defensible by nobody.
 *
 * Compares BIASES, never numbers — 209 and 213 average to a value neither roast
 * used, and nothing numeric may cross a lot or a profile.
 */
export function correctFromHistory(input: CorrectionInput): HistoryCorrection
```

- [ ] **Step 4: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Let only physically selected lots correct a first-roast bias"
```

---

### Task 3f: The batch profile is the boundary of every numeric pool

**Fixes a defect that exists today.** `observed-evidence.ts` has no machine
field — `db.ts:612` builds candidates from `greenInGrams` and `cupGoal` alone —
so a **Probat P12 roast at 600 g pools with a Kaleido M10 roast at 600 g** and
their probe readings average together.

- [ ] **Step 1: Write the failing test**

```ts
  it("never pools roasts from different machines", () => {
    const m10 = { ...target, machineBatchProfileId: "m10-600" };
    const probat = { ...candidate, machineBatchProfileId: "p12-600" };
    for (const policy of Object.values(ELIGIBLE)) expect(policy(m10, probat)).toBe(false);
  });

  it("excludes a roast with no machine from every numeric pool", () => {
    const orphan = { ...candidate, machineBatchProfileId: null };
    for (const policy of Object.values(ELIGIBLE)) expect(policy(target, orphan)).toBe(false);
  });

  it("never infers profile identity from the scale reading", () => {
    const same = { ...candidate, machineBatchProfileId: "m10-600", greenInGrams: 598 };
    expect(ELIGIBLE.DELTA_BT({ ...target, machineBatchProfileId: "m10-600" }, same)).toBe(true);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/observed-evidence.test.ts` — FAIL, the Probat roast is eligible.

- [ ] **Step 3: Make the profile the boundary**

```ts
/**
 * Same MachineBatchProfile. The hard boundary for every numeric comparison.
 *
 * Was a batch-size comparison, so a Probat P12 roast at 600 g pooled with a
 * Kaleido M10 roast at 600 g and their probe readings averaged. Invisible while
 * one machine exists; wrong from the first day of the second.
 *
 * A roast with no machine belongs to no profile and is never eligible. It stays
 * visible in the log and in same-lot context, labelled "machine not recorded —
 * excluded from machine evidence".
 */
const sameProfile = (t: EvidenceTarget, c: EvidenceRoast) =>
  c.id !== t.id &&
  c.machineBatchProfileId != null &&
  c.machineBatchProfileId === t.machineBatchProfileId;
```

- [ ] **Step 4: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Make the batch profile the boundary of every numeric pool"
```

---

### Task 3g: Legacy roasts get a null profile, never a guessed one

Every new plan persists `machineBatchProfileId`. Every existing roast predates
the field. **This task decides what happens to them, once, explicitly.**

**Files:** Create `src/features/roasts/lib/migrate-profile.ts` + test. Modify `src/test/seed.ts`, `src/test/db.ts`, migration.
**Consumes:** `MachineBatchProfile` (3), the evidence boundary (3f).

- [ ] **Step 1: Write the failing test**

```ts
describe("legacy roasts and batch profiles", () => {
  it("NEVER infers a profile from the recorded green weight", () => {
    const roast = legacyRoast({ greenInGrams: 598, roasterId: "m10" });
    expect(migrateProfile(roast).machineBatchProfileId).toBeNull();
  });

  it("does not infer one from an exact round weight either", () => {
    // 600 is not more knowable than 598. Both are what the scale said.
    const roast = legacyRoast({ greenInGrams: 600, roasterId: "m10" });
    expect(migrateProfile(roast).machineBatchProfileId).toBeNull();
  });

  it("migrates deliberately when the PLANNED machine and size were recorded", () => {
    const roast = legacyRoast({ greenInGrams: 598, plannedMachineId: "m10", plannedBatchSizeG: 600 });
    expect(migrateProfile(roast).machineBatchProfileId).toBe("m10-600");
  });

  it("keeps a null-profile roast fully visible", () => {
    const r = migrateProfile(legacyRoast({ greenInGrams: 598 }));
    expect(r.hidden).toBeUndefined();
    expect(r.greenInGrams).toBe(598);
  });

  it("allows it as same-lot narrative history", () => {
    expect(sameLotHistory(lotId)).toContainEqual(expect.objectContaining({ id: legacyId }));
  });

  it("excludes it from every profile numeric pool", () => {
    const pool = evidenceFor("DRY_END_TEMP_C", { machineBatchProfileId: "m10-600" });
    expect(pool.map((r) => r.id)).not.toContain(legacyId);
  });

  it("gives it no history vote, having no stored bias", () => {
    expect(lotVotes(shortlist).find((v) => v.roastId === legacyId)).toBeUndefined();
  });

  it("accepts a profile assigned by hand later", () => {
    const r = assignProfile(legacyRoast({ greenInGrams: 598 }), "m10-600", { byUserAt: now });
    expect(r.machineBatchProfileId).toBe("m10-600");
    expect(r.profileAssignedByHand).toBe(true);
  });

  it("lets a FIXTURE declare its own profile, which is not inference", () => {
    expect(seededRoast("batch-10").machineBatchProfileId).toBe("m10-600");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/migrate-profile.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the migration**

```ts
/**
 * greenInGrams IS A SCALE READING. It is never the profile.
 *
 * 598 g must not map to the 600 g profile. It is what the scale said after the
 * roaster stopped pouring, and it could have been a 600 g plan slightly under,
 * a deliberate 595 g test, or a 1000 g profile abandoned early. The profile is
 * what the roaster INTENDED; the weight is what HAPPENED; no arithmetic
 * recovers the first from the second.
 *
 * Inferring it would fill the evidence pools with confident guesses, which is
 * strictly worse than leaving them empty: an empty pool says "no evidence" and
 * a guessed one says "evidence".
 */
export const migrateProfile = (r: LegacyRoast): Roast => ({
  ...r,
  machineBatchProfileId:
    r.plannedMachineId != null && r.plannedBatchSizeG != null
      ? profileId(r.plannedMachineId, r.plannedBatchSizeG)   // deliberate: an explicit PLANNED record
      : null,                                                // everything else
});
```

- [ ] **Step 4: Label it in the UI**

A null-profile roast reads **"batch profile not recorded — excluded from machine
evidence"**, beside the existing "machine not recorded" label from Task 3f. Not
an error state and not a nag: a true statement about an old roast, with a
**"Set the batch profile"** action for when a human knows what it was.

Seed and fixture data **may declare `machineBatchProfileId` explicitly** — a
fixture stating its own intent is not the app inferring one. What is forbidden
is deriving profile identity from a recorded weight at runtime.

- [ ] **Step 5: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Give legacy roasts a null batch profile rather than a guessed one"
```

---

### Task 3h: `resolvePlan()` — one order, one interpretation

Biases and a cup goal go in; one immutable executable plan comes out. **Every
step below has exactly one interpretation.** Where two were previously possible,
this task closes one. See `machine-model.md` §2 `resolvePlan()`.

**Files:** Create `src/entities/roast/resolve-plan.ts` + test.
**Consumes:** `MachineBatchProfile`, `SequencePatch` (3), `isReachable`, `assertValidChargeTarget` (1).
**Produces:** `SequencePatch`, `applyPatch()`, `resolvePlan()`, `ResolvedPlan`, `ResolvedSourceEntry`, `PhaseTargets`, `strip()`.

- [ ] **Step 1: Write the failing test**

```ts
describe("resolvePlan", () => {
  it("resolves each early-energy bias into a materially different sequence", () => {
    const g = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "GENTLER",  cupGoal: OMNI, machine: M10 });
    const s = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: OMNI, machine: M10 });
    const t = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STRONGER", cupGoal: OMNI, machine: M10 });

    // Not "the objects differ" — the DRIVEN BEHAVIOUR differs, on a named channel.
    const heatAt = (r, stepId) =>
      r.resolvedSequence.find((x) => x.stepId === stepId)
        .setpoints.find((sp) => sp.channelId === "heater").value;   // plain number

    // GENTLER steps the early full-heat stages down one increment.
    expect(heatAt(g, "s5")).toBeLessThan(heatAt(s, "s5"));
    // STRONGER cannot raise heat past the machine's real 100 ceiling, so it
    // HOLDS full heat one stage longer by bringing the NEXT step back up.
    // NOT a timing override: sixteen of seventeen M10 stages run on cues and
    // have no clock position to move.
    expect(heatAt(t, "s6")).toBeGreaterThan(heatAt(s, "s6"));
    expect(heatAt(t, "s6")).toBe(100);
  });

  it("keeps STANDARD identical to the base sequence", () => {
    const s = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: OMNI, machine: M10 });
    expect(s.resolvedSequence).toEqual(strip(profile.baseSequence));
  });

  it("hands out an executable sequence with no labels on it", () => {
    const s = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: OMNI, machine: M10 });
    expect(s.resolvedSequence[0]!.setpoints[0]!.value).toEqual(expect.any(Number));
    expect(s.resolvedSequence[0]!.setpoints[0]).not.toHaveProperty("source");
  });

  it("carries a source for every resolved number, beside the sequence", () => {
    const s = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: OMNI, machine: M10 });
    const numbers = s.resolvedSequence.flatMap((st) => [st, ...st.setpoints]).length;
    expect(s.resolvedSources).toHaveLength(numbers);
  });

  it("lets the patch's source win for the values it replaced, and only those", () => {
    // A profile calibrated in one place must read that way on the run sheet:
    // one row "measured on batch 14", the row above still "starting guess".
    const calibrated = withOverride(profile, "GENTLER", "s2", "heater", 75, "MACHINE_DEFAULT");
    const g = resolvePlan({ profile: calibrated, chargeBias: "STANDARD", earlyEnergyBias: "GENTLER", cupGoal: OMNI, machine: M10 });
    expect(sourceOf(g, "s2", "heater")).toMatchObject({ source: "MACHINE_DEFAULT", fromBias: "GENTLER" });
    expect(sourceOf(g, "s2", "airflow").source).toBe("STARTING_GUESS");
    expect(sourceOf(g, "s2", "airflow").fromBias).toBeUndefined();
  });

  it("puts the cup goal in the targets and NOWHERE in the sequence", () => {
    const omni    = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: OMNI,    machine: M10 });
    const clarity = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: CLARITY, machine: M10 });

    expect(clarity.resolvedSequence).toEqual(omni.resolvedSequence);   // not one atSeconds moved
    expect(clarity.resolvedTargets.developmentSeconds)
      .not.toEqual(omni.resolvedTargets.developmentSeconds);
    expect(clarity.resolvedTargets.deltaBtC).not.toEqual(omni.resolvedTargets.deltaBtC);
    expect(clarity.resolvedTargets.dryingSeconds)                      // no goal claims to move drying
      .toEqual(omni.resolvedTargets.dryingSeconds);
  });

  it("composes goal offsets onto the profile's own base, not onto a constant", () => {
    const wide = { ...profile, developmentSeconds: sourced({ min: 100, max: 120 }, "MEASURED") };
    const r = resolvePlan({ profile: wide, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: CLARITY, machine: M10 });
    expect(r.resolvedTargets.developmentSeconds.min)
      .toBe(100 + CLARITY.developmentOffsetSeconds);
  });

  it("resolves the charge target for the chosen bias, sensor and all", () => {
    const r = resolvePlan({ profile, chargeBias: "STRONGER", earlyEnergyBias: "STANDARD", cupGoal: OMNI, machine: M10 });
    expect(r.resolvedCharge).toEqual({ sensorId: "beadProbe", value: 213, unit: "CELSIUS" });
  });

  it("proves every resolved setpoint is reachable on the selected machine", () => {
    for (const bias of BIASES) {
      const r = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: bias, cupGoal: OMNI, machine: M10 });
      for (const step of r.resolvedSequence)
        for (const sp of step.setpoints)
          expect(isReachable(channel(M10, sp.channelId), sp.value)).toBe(true);
    }
  });

  it("FAILS rather than rounding a value the machine cannot produce", () => {
    const bad = patchProfile(profile, { stepId: "s2", channelId: "heater", value: 47 });
    expect(() => resolvePlan({ profile: bad, chargeBias: "STANDARD", earlyEnergyBias: "GENTLER", cupGoal: OMNI, machine: M10 }))
      .toThrow(/heater.*47/);
  });

  it("FAILS when a patch names a step the sequence does not have", () => {
    const bad = patchProfile(profile, { stepId: "does-not-exist", channelId: "heater", value: 50 });
    expect(() => resolvePlan({ profile: bad, chargeBias: "STANDARD", earlyEnergyBias: "GENTLER", cupGoal: OMNI, machine: M10 }))
      .toThrow(/does-not-exist/);
  });

  it("snapshots the resolution so a later profile edit cannot rewrite history", () => {
    const r = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: OMNI, machine: M10 });
    const saved = savePlan(r);
    calibrate(profile, "dryEndTempC", 168);
    profile.charge.STANDARD = sourced({ sensorId: "beadProbe", value: 205, unit: "CELSIUS" }, "ADJUSTED");
    expect(saved.resolvedCharge.value).toBe(211);
    expect(saved.profileRevision).toBe(r.profileRevision);
    expect(saved.machineSnapshot.controlChannels).toEqual(M10.controlChannels);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/entities/roast/resolve-plan.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the resolver**

```ts
/**
 * Early energy is a PATCH onto baseSequence, not an alternate sequence.
 * It may override setpoints and triggers; it may NOT add or remove steps.
 *
 * A bias changes how the machine is driven through the roast, not what the
 * steps of the roast are. A bias needing its own step is a different base
 * sequence, and therefore a different profile.
 */
export interface SequencePatch {
  setpointOverrides: readonly { stepId: string; channelId: string; value: Sourced<number> }[];
  triggerOverrides:  readonly { stepId: string; trigger: StepTrigger }[];
}

/**
 * THE resolution order. Each stage touches exactly what its comment says.
 *
 *   1. base          sequence = profile.baseSequence
 *   2. early energy  sequence = applyPatch(sequence, earlyEnergy[bias])
 *   3. cup goal      targets  = goal offsets composed onto the profile's phases
 *                              — TARGETS ONLY. No atSeconds moves here. Ever.
 *   4. charge        charge   = profile.charge[bias], validated against a sensor
 *   5. validate      every setpoint reachable, every stepId real
 *   6. snapshot      freeze, and store by value on the plan
 */
export function resolvePlan(input: ResolveInput): ResolvedPlan {
  let sequence = input.profile.baseSequence.value ?? [];
  sequence = applyPatch(sequence, input.profile.earlyEnergy[input.earlyEnergyBias].value);

  // Step 3. A cup goal moves what the roaster AIMS AT, never what the machine
  // is set to. Development time is an outcome steered toward by watching the
  // roast — not a setpoint dialled in at 0:00. Writing a goal's window into a
  // control step would encode a causal link the machine does not have.
  const resolvedTargets = applyGoalOffsets(input.profile, input.cupGoal);

  const resolvedCharge = input.profile.charge[input.chargeBias].value;
  assertValidChargeTarget(input.machine, resolvedCharge);

  // Step 5. Unreachable FAILS. Not rounded to the nearest reachable value, and
  // not saved with a warning: rounding silently means the plan says one thing
  // and the machine does another, and every later comparison is then against a
  // number nobody ran.
  assertSequenceExecutable(input.machine, sequence);

  // Step 6. The executable sequence is PLAIN — nothing driving the machine
  // carries a label. The sources come out beside it so the run sheet can still
  // explain each number, with the patch's source winning for exactly the values
  // it replaced and every untouched number keeping the base sequence's own.
  return freeze({ resolvedSequence: strip(sequence), resolvedCharge, resolvedTargets,
                  resolvedSources: sourcesOf(sequence),
                  machineSnapshot: snapshot(input.machine),
                  profileRevision: input.profile.revision });
}

/** Drying is excluded deliberately: no cup goal currently claims to move it. */
const applyGoalOffsets = (p: MachineBatchProfile, g: CupGoalOffsets): PhaseTargets => ({
  dryingSeconds:      p.dryingSeconds.value,
  maillardSeconds:    offset(p.maillardSeconds.value,    g.maillardOffsetSeconds),
  developmentSeconds: offset(p.developmentSeconds.value, g.developmentOffsetSeconds),
  deltaBtC:           offset(p.deltaBtC.value,           g.deltaBtOffsetC),
});
```

- [ ] **Step 4: Run and commit**

```bash
pnpm vitest run src/entities/roast/resolve-plan.test.ts
pnpm verify
git add -A && git commit -m "Resolve a plan in one fixed order, with early energy as a patch"
```

---

### Task 3i: Cup goals become offsets, and they move targets only

**Files:** Modify `src/entities/roast/cup-goal.ts`, `src/features/roasts/lib/roast-plan.ts`. Test: `roast-plan.test.ts`.
**Consumes:** `resolvePlan()` (3h), `MachineBatchProfile.deltaBtC` (3).

- [ ] **Step 1: Write the failing test**

```ts
  it.todo("reads timing from the selected profile's persisted batch-prior result");

  it("does not move one profile when another is edited", async () => {
    const before = resolvePlan({ profileId: "m10-1000", cupGoal: "OMNI" }).maillard;
    await updateMachineBatchProfile("m10-500", { maillardSeconds: [170, 190] });
    expect(resolvePlan({ profileId: "m10-500", cupGoal: "OMNI" }).maillard).not.toEqual(before);
    expect(resolvePlan({ profileId: "m10-1000", cupGoal: "OMNI" }).maillard).toEqual(before);
  });

  it("keeps a cup goal to a relative intention", () => {
    expect(CUP_GOAL_META.OMNI.maillardOffsetSeconds).toEqual([0, 0]);
    expect(CUP_GOAL_META.CLARITY.maillardOffsetSeconds[0]).toBeLessThan(0);
    expect(CUP_GOAL_META.OMNI).not.toHaveProperty("maillardRange");
  });

  it("composes delta BT onto the profile's base", () => {
    expect(resolvePlan({ profileId: "m10-800", cupGoal: "MILK" }).resolvedTargets.deltaBtC)
      .toEqual(compose(profileAt(800).deltaBtC.value, CUP_GOAL_META.MILK.deltaBtOffsetC));
  });

  it("changes the TARGETS and leaves every control step alone", () => {
    const omni    = resolvePlan({ profileId: "m10-800", cupGoal: "OMNI" });
    const clarity = resolvePlan({ profileId: "m10-800", cupGoal: "CLARITY" });
    expect(clarity.resolvedSequence).toEqual(omni.resolvedSequence);
    expect(clarity.resolvedTargets.developmentSeconds)
      .not.toEqual(omni.resolvedTargets.developmentSeconds);
  });

  it("preserves today's numbers at the seeded profile", () => {
    expect(resolvePlan({ profileId: "m10-600", cupGoal: "OMNI" }).maillard)
      .toEqual({ low: "3:05", high: "3:25" });
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/roast-plan.test.ts` — FAIL, `maillardOffsetSeconds` undefined.

- [ ] **Step 3: Convert absolutes to offsets**

```ts
/**
 * A cup goal is an INTENTION, not a machine timing.
 *
 * These were absolute ranges — OMNI meant Maillard 3:05–3:25 regardless of
 * machine or batch size, so a 500 g and a 1000 g roast read one table merely
 * because both were omni. Absolute times belong to the batch profile; the goal
 * says how far from that profile's baseline to sit.
 *
 * Every offset is today's value minus today's omni value, so this moves no
 * number. It changes what CAN move later: a profile can shift with its own
 * evidence without dragging five cup goals along.
 *
 * deltaBtOffsetC composes onto MachineBatchProfile.deltaBtC — an offset with no
 * base is not implementable, so the two land together.
 *
 * WHAT THESE OFFSETS MOVE: the TARGET WINDOWS the run sheet judges the roast
 * against. They move no ControlStep.atSeconds, ever — resolvePlan() step 3.
 * Development time is an outcome the roaster steers toward by watching the
 * roast, not a setpoint that can be dialled in at 0:00; writing a goal's window
 * into a control step would encode a causal link the machine does not have.
 *
 * Drying has no offset, deliberately: no cup goal currently claims to move it.
 */
```

- [ ] **Step 4: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Move absolute phase times onto profiles, cup goals to offsets"
```

---

## Phase A — Remove false authority. Change no values.

### Task 4: Drop the rate-of-rise target numbers, keep the cue

- [ ] **Step 1: Write the failing test**

```ts
  it("gates stages on bead temperature, never on a rate-of-rise number", () => {
    for (const row of sheet().rows) expect(row.condition).not.toMatch(/RoR\s*[\d.]/);
  });
  it("keeps rate of rise in the rules as something to watch", () => {
    const rules = sheet().rules.join(" ");
    expect(rules).toMatch(/momentum|flatten/i);
    expect(rules).not.toMatch(/RoR (under|over) \d/);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/run-sheet.test.ts` — FAIL, received `"BT ~165° · RoR 6–7"`.

- [ ] **Step 3: Delete `gate()` and unwrap its three call sites**

- [ ] **Step 4: Rewrite the two numeric rules as observations**

```ts
  "Momentum collapsing into first crack — bead temperature flattening, cracks slow to start. Hold energy and airflow. Do not cut on schedule.",
  "Climbing hard into first crack — bead temperature still accelerating. Ease energy, raise airflow a step.",
```

- [ ] **Step 5: Record the reasoning in the header**

```ts
/**
 * NO RATE-OF-RISE TARGET NUMBERS.
 *
 * The old gates (6–7 at dry end, 3.5–4.5 into first crack) contradicted this
 * file's own bead temperatures — 165° to 193° across a 3:05–3:25 Maillard
 * averages 8.6°/min, and a falling curve cannot start a stretch below its own
 * average. They were also invented.
 *
 * Rate of rise itself is NOT discarded. It stays in the rules as something to
 * read on one machine. What it must not be is an authored target, or a number
 * compared against another machine.
 */
```

- [ ] **Step 6: Run and commit**

```bash
pnpm vitest run src/features/roasts
git add -A && git commit -m "Drop invented rate-of-rise targets, keep rate of rise as a cue"
```

---

### Task 5: Say where each number came from, including derived ones

An earlier revision made the Dry end row print *"log it"* while `preDry()` and
`maillardBt()` kept using 165 °C to generate eight precise-looking Rise and
Maillard temperatures — the same dishonesty moved downstream.

**Consumes:** `NumberSourceValue`, `weakestSource()` (Task 0), profile anchors (Task 3).

- [ ] **Step 1: Write the failing test**

```ts
  it("marks interpolated rows as resting on a starting guess", () => {
    for (const row of sheet().rows.filter((r) => r.stage === "Rise"))
      expect(row.conditionSource).toBe("STARTING_GUESS");
  });
  it("names which anchors are unmeasured, at the top of the sheet", () => {
    expect(sheet().unmeasuredAnchors).toEqual(["dry end", "first crack"]);
  });
  it("upgrades them once both anchors are measured", () => {
    const built = sheet({ dryEndTempC: 168, firstCrackTempC: 196 });
    expect(built.rows.filter((r) => r.stage === "Rise")[0]?.conditionSource).toBe("MEASURED");
    expect(built.unmeasuredAnchors).toEqual([]);
  });
  it("asks for a dry end reading rather than printing an unmeasured one", () => {
    expect(rowFor(sheet(), "Dry end")?.condition).toBe("log it — becomes this lot's number");
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/run-sheet.test.ts` — FAIL, `conditionSource` undefined.

- [ ] **Step 3: Track the source through the interpolations**

```ts
  const dryEndSource = dryEndTempC != null ? "MEASURED" : "STARTING_GUESS";
  const fcSource     = firstCrackBt != null ? "MEASURED" : "STARTING_GUESS";
  // Every Rise and Maillard row is interpolated between these two anchors, so
  // each inherits the weaker. Rendering `BT ~150°` off a guessed anchor without
  // saying so is the failure this exists to prevent.
  const interpolatedSource = weakestSource([dryEndSource, fcSource]);
```

- [ ] **Step 4: Render the marker**

Mark any `STARTING_GUESS` row, and print `unmeasuredAnchors` under the header as
*"Dry end and first crack are starting guesses — every bead temperature between
them is worked out from them."*

- [ ] **Step 5: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Say where each run sheet number came from, including derived ones"
```

---

### Task 6: The run sheet renders the machine's channels

- [ ] **Step 1: Write the failing test**

```ts
  it("renders one column per channel the machine exposes", () => {
    render(<RunSheetView sheet={sheetFor(M10_CONFIG)} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent))
      .toEqual(expect.arrayContaining(["Heat", "Air", "Drum"]));
  });
  it("renders two columns for a machine with no agitation channel", () => {
    render(<RunSheetView sheet={sheetFor(FLUID_BED_CONFIG)} />);
    expect(screen.queryByRole("columnheader", { name: /drum/i })).toBeNull();
  });
  it("renders both energy channels for a machine that has two", () => {
    render(<RunSheetView sheet={sheetFor(TWO_ELEMENT_CONFIG)} />);
    expect(screen.getByRole("columnheader", { name: /radiant/i })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: /convective/i })).toBeVisible();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/components/run-sheet` — FAIL, columns are hardcoded.

- [ ] **Step 3: Drive columns from `machine.controlChannels`**

Ordered by `ordinal`, labelled by `channel.label`, formatted with
`channel.unit`. The three-column grid becomes N columns.

- [ ] **Step 4: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Render run sheet columns from the machine's control channels"
```

---

## Phase B — Measure what has never been measured

### Task 7: `dryEndTempC` end to end

- [ ] **Step 1: Write the failing test**

```ts
  it("captures a dry end bead temperature", async () => {
    const { user } = renderForm();
    await user.type(await screen.findByLabelText(/dry end temp/i), "166");
    await user.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(db.roast("roast-14")?.dryEndTempC).toBe(166));
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/components/roast-details/roast-edit-form.test.tsx` — FAIL, no such label.

- [ ] **Step 3: Add the field**

```graphql
  """
  Bead temperature at dry end. The run sheet gates drying on this and, until
  now, asserted a value it could not check — then quietly interpolated eight
  more rows from it. Null means not recorded; the sheet then marks every derived
  row as a starting guess.
  """
  dryEndTempC: Float
```

Seed every existing roast `null`. Add to `RoastDetail` and to `FIELDS` in the
edit form (`placeholder: "165"`, `kind: "celsius"`, in roast order).

- [ ] **Step 4: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Record the dry end bead temperature the run sheet asks for"
```

---

### Task 8: Corrections captured with three states

- [ ] **Step 1: Write the failing test**

```ts
  it("leaves corrections null until the question is answered", async () => {
    const { user } = renderForm();
    await user.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(db.roast("roast-14")?.corrections).toBeNull());
  });
  it("records an explicit 'no changes' as an empty list", async () => {
    const { user } = renderForm();
    await user.click(screen.getByRole("radio", { name: /^no$/i }));
    await user.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(db.roast("roast-14")?.corrections).toEqual([]));
  });
  it("records a setpoint change against a step and a channel", async () => {
    const { user } = renderForm();
    await user.click(screen.getByRole("radio", { name: /^yes$/i }));
    await user.click(screen.getByRole("button", { name: /add correction/i }));
    await user.selectOptions(screen.getByLabelText(/step/i), "s13");
    await user.selectOptions(screen.getByLabelText(/what changed/i), "CHANNEL_SETPOINT_CHANGE");
    await user.selectOptions(screen.getByLabelText(/channel/i), "heater");
    await user.type(screen.getByLabelText(/actual value/i), "45");
    await user.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(db.roast("roast-14")?.corrections).toEqual([
      { kind: "CHANNEL_SETPOINT_CHANGE", stepId: "s13", channelId: "heater", actualValue: 45 }]));
  });
  it("offers only channels the roast's machine actually has", () => {
    renderForm({ machine: FLUID_BED_CONFIG });
    expect(screen.queryByRole("option", { name: /drum/i })).toBeNull();
  });
  it("leaves every historical roast null, not clean", () => {
    for (const r of db.roasts()) expect(r.corrections).toBeNull();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/components/roast-details` — FAIL, no such control.

- [ ] **Step 3: Ask once, three states**

> **Any changes from the plan during roasting?**
> ( ) No — followed the plan → `[]` · ( ) Yes → the list · ( ) Not recorded → `null`

Unanswered stays `null`. The channel picker is driven by the roast's machine.

- [ ] **Step 4: Snapshot the profile sequence onto the plan**

In `saveRoastPlan`, copy the resolved sequence and `profileRevision`, with a
comment that a later calibration must never rewrite an executed plan.

- [ ] **Step 5: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Capture corrections against steps and channels, with three states"
```

---

## Phase C — Evidence, matched per measurement

### Task 9: All eight measurements, selected per measurement

The baseline promises eight; an earlier revision implemented five. **Do not
promise a metric the API cannot request.**

- [ ] **Step 1: Write the failing test**

```ts
  it("supports every measurement the baseline promises", () => {
    expect(Object.keys(MEASUREMENT_VALUE).sort()).toEqual([
      "DELTA_BT", "DEVELOPMENT_SECONDS", "DRY_END_SECONDS", "DRY_END_TEMP_C",
      "FIRST_CRACK_TEMP_C", "TURNING_POINT_SECONDS", "TURNING_POINT_TEMP_C",
      "WEIGHT_LOSS_PCT"]);
    for (const m of Object.keys(MEASUREMENT_VALUE)) {
      expect(ELIGIBLE[m]).toBeDefined();
      expect(MEASUREMENT_SHORTLIST_QUESTIONS[m]).toBeDefined();
    }
  });
  it("ignores cup goal for turning point", () => {
    expect(ELIGIBLE.TURNING_POINT_SECONDS(target, otherGoalSameProfile)).toBe(true);
  });
  it("requires cup goal for delta BT", () => {
    expect(ELIGIBLE.DELTA_BT(target, otherGoalSameProfile)).toBe(false);
  });
  it("keeps a distant coffee eligible — there is no closeness cutoff", () => {
    expect(ELIGIBLE.WEIGHT_LOSS_PCT(target, distantButSameProfile)).toBe(true);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/observed-evidence.test.ts` — FAIL, three measurements missing.

- [ ] **Step 3: Write the tables**

```ts
const MEASUREMENT_VALUE: Record<MeasurementValue, (r: RoastRecord) => number | null> = {
  TURNING_POINT_SECONDS: (r) => r.turningPointSeconds,
  TURNING_POINT_TEMP_C:  (r) => r.turningPointTempC,
  DRY_END_SECONDS:       (r) => r.dryEndSeconds,
  DRY_END_TEMP_C:        (r) => r.dryEndTempC,
  FIRST_CRACK_TEMP_C:    (r) => r.firstCrackTempC,
  DEVELOPMENT_SECONDS:   (r) => derived(r).developmentSeconds,
  DELTA_BT:              (r) => derived(r).deltaBtC,
  WEIGHT_LOSS_PCT:       (r) => derived(r).weightLossPct,
};

/**
 * Eligibility is a BOUNDARY, never a tolerance. Profile always; cup goal only
 * where the measurement is goal-sensitive — cup goal has nothing to do with
 * when the turning point occurs, and splitting that evidence by goal throws
 * most of it away for nothing.
 *
 * There is deliberately no density or moisture cutoff: an earlier draft had
 * ±25 g/L and ±0.8 pp, and the tight tier never fired once across ten pairs of
 * real lots.
 */
export const ELIGIBLE: Record<MeasurementValue, MatchingPolicy> = {
  TURNING_POINT_SECONDS: sameProfile,
  TURNING_POINT_TEMP_C:  sameProfile,
  DRY_END_SECONDS:       sameProfile,
  DRY_END_TEMP_C:        sameProfile,
  FIRST_CRACK_TEMP_C:    sameProfile,
  DEVELOPMENT_SECONDS:   (t, c) => sameProfile(t, c) && sameGoal(t, c),
  DELTA_BT:              (t, c) => sameProfile(t, c) && sameGoal(t, c),
  WEIGHT_LOSS_PCT:       (t, c) => sameProfile(t, c) && sameGoal(t, c),
};
```

- [ ] **Step 4: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Support all eight promised measurements with per-measurement selection"
```

---

### Task 10: The shortlist keeps every reason

- [ ] **Step 1: Write the failing test**

```ts
  it("keeps all reasons when one coffee answers several questions", () => {
    const [first] = relevantCoffees({ target, candidates });
    expect(first.reasons).toEqual(["NEAREST_DENSITY", "NEAREST_MOISTURE", "SAME_BASE_PROCESS"]);
  });
  it("lists a coffee once even so", () => {
    expect(relevantCoffees({ target, candidates }).filter((c) => c.id === "kenya")).toHaveLength(1);
  });
  it("reports real differences and never a score", () => {
    const [first] = relevantCoffees({ target, candidates });
    expect(first.differences).toEqual({ densityGramsPerLitre: 0, moisturePct: 0, sameBaseProcess: true });
    expect(first).not.toHaveProperty("score");
  });
  it("gets nothing from an unrecorded process", () => {
    const list = relevantCoffees({ target: unrecordedProcess, candidates });
    expect(list.every((c) => !c.reasons.includes("SAME_BASE_PROCESS"))).toBe(true);
  });
  it("matches on a shared trait only when BOTH sides recorded one", () => {
    // An empty list shares nothing with anything — including another empty
    // list. This replaces SAME_FERMENTATION, whose special case for
    // "unspecified on both sides" now falls out of the rule instead.
    const list = relevantCoffees({ target: anaerobicNatural, candidates });
    expect(list.find((c) => c.id === "colombia").reasons).toContain("SHARED_PROCESSING_TRAITS");
    const bare = relevantCoffees({ target: noTraits, candidates });
    expect(bare.every((c) => !c.reasons.includes("SHARED_PROCESSING_TRAITS"))).toBe(true);
  });
  it("marks voting rights PER AXIS, without dropping the entries that have none", () => {
    // target 845 g/L (HIGH) / 11.4% (HIGH)
    const list = relevantCoffees({ target: dense845wet114, candidates: exampleB });
    const colombia  = list.find((c) => c.id === "colombia");   // 876 HIGH / 10.2 MID
    const guatemala = list.find((c) => c.id === "guatemala");  // 806 MID  / 11.2 HIGH
    const kenya     = list.find((c) => c.id === "kenya");      // process only

    expect(colombia.mayVoteOnCharge).toBe(true);
    expect(colombia.mayVoteOnEarlyEnergy).toBe(false);
    expect(guatemala.mayVoteOnCharge).toBe(false);
    expect(guatemala.mayVoteOnEarlyEnergy).toBe(true);
    expect(kenya.mayVoteOnCharge).toBe(false);
    expect(kenya.mayVoteOnEarlyEnergy).toBe(false);

    expect(kenya.reasons).toEqual(["SAME_BASE_PROCESS"]);   // still listed, in full
  });
  it("gives no vote on an axis whose measurement was never recorded", () => {
    const list = relevantCoffees({ target: dense845wet114, candidates: [noMoistureRecorded] });
    expect(list[0].mayVoteOnEarlyEnergy).toBe(false);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/coffee-similarity.test.ts` — FAIL, `reasons` is a single value.

- [ ] **Step 3: Deduplicate the coffee, union the reasons**

```ts
/**
 * A shortlist of separately-answerable questions, not a ranking.
 *
 * No total order and no score: ordering density against moisture needs a
 * weight, nothing supports one, and a weight buried in a scoring function is
 * less visible than one in a table.
 *
 * Deduplicate the COFFEE, keep every REASON. A coffee answering three questions
 * reads "nearest by density · nearest by moisture · also washed"; discarding
 * all but the first would throw away what makes the panel worth reading.
 *
 * A short list is a DISPLAY limit, never a claim the rest are incomparable.
 * SHORTLIST_PROCESS_LIMIT is UI policy, not roasting science.
 *
 * THE FOUR QUESTIONS: NEAREST_DENSITY and NEAREST_MOISTURE each select exactly
 * one coffee; SAME_BASE_PROCESS and SHARED_PROCESSING_TRAITS select up to
 * SHORTLIST_PROCESS_LIMIT. The first two compare MEASUREMENTS; the last two
 * compare labels a human typed.
 *
 * That distinction is why each entry carries mayVoteOnCharge and
 * mayVoteOnEarlyEnergy — SEPARATELY. generic-v1 reads density for charge and
 * moisture for early energy, so a lot that is nearest by moisture has
 * demonstrated nothing about charge; each axis is judged on the measurement it
 * actually reads, plus the band gate in Task 3e.
 *
 * Being worth looking at and being allowed to change the plan are separate
 * privileges, and an entry that can vote on neither is still shown in full.
 */
```

- [ ] **Step 4: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Keep every shortlist reason when deduplicating a coffee"
```

---

### Task 11: Weight loss keeps its evidence and loses no colour

- [ ] **Step 1: Write the failing test**

```ts
  it("never colours weight loss, however far from the pack", () => {
    expect(cellFor(strip({ greenInGrams: 600, roastedOutGrams: 500 }), "Weight loss").tone)
      .toBe("neutral");
  });
  it("puts your own range under it when there is enough evidence", () => {
    expect(cellFor(strip({ weightLossEvidence:
      { low: 12.4, high: 14.1, label: "8 roasts · 3 lots" } }), "Weight loss").sub)
      .toBe("your roasts 12.4–14.1% · 8 roasts · 3 lots");
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/comparison-strip.test.ts` — FAIL, `sub` carries no evidence.

- [ ] **Step 3: Extend the existing comment, do not reverse it**

```ts
 * Still true after the evidence review, and nearly reversed by it. Münchow et
 * al. found roast colour a stronger predictor of flavour than timing, and
 * weight loss is the closest stand-in available — which argued for making it a
 * target. It does not survive the detail: the quoted 11–13% window is light
 * sample-roasting practice and moves with green moisture, which is also why its
 * evidence matches on moisture. An evidence line, not a colour.
```

- [ ] **Step 4: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Show weight loss with its own evidence, still uncoloured"
```

---

### Task 12: Two adoption actions, two bars

- [ ] **Step 1: Write the failing test**

```ts
  it("offers same-lot roasts individually, never a median of them", () => {
    // A median of 166/168/167 is a value nobody roasted, and one field lifted
    // from it belongs to no coherent profile. Same-lot adoption copies a ROAST.
    render(<EvidenceBesidePlan action="USE_FOR_THIS_PLAN" sameLotRoasts={threeRoasts} />);
    expect(screen.queryByText(/median/i)).toBeNull();
    expect(screen.getByRole("button", { name: /copy batch 10/i })).toBeVisible();
  });
  it("leads with the reference roast", () => {
    render(<EvidenceBesidePlan action="USE_FOR_THIS_PLAN" sameLotRoasts={threeRoasts} />);
    expect(screen.getAllByRole("button", { name: /copy batch/i })[0])
      .toHaveAccessibleName(/copy batch 10/i);
  });
  it("does not offer calibration review from a single lot", () => {
    render(<EvidenceBesidePlan action="REVIEW_FOR_CALIBRATION"
      evidence={{ median: 167, n: 8, distinctLots: 1 }} />);
    expect(screen.queryByRole("button", { name: /review/i })).toBeNull();
    expect(screen.getByText(/8 roasts · 1 lot/)).toBeVisible();
  });
  it("shows thin evidence without offering it", () => {
    render(<EvidenceBesidePlan action="REVIEW_FOR_CALIBRATION"
      evidence={{ median: 167, n: 3, distinctLots: 1 }} />);
    expect(screen.queryByRole("button", { name: /review/i })).toBeNull();
    expect(screen.getByText(/3 roasts · 1 lot/)).toBeVisible();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/components/roast-details/evidence-beside-plan.test.tsx` — FAIL, module renders a median.

- [ ] **Step 3: Separate the actions**

```ts
/**
 * Two actions. They differ in BAR and in SHAPE, and conflating either breaks
 * something.
 *
 * USE_FOR_THIS_PLAN — copies a ROAST, not a number. Same-lot history is usually
 *   the best evidence there is, so the distinct-lot bar deliberately does not
 *   apply — one lot is one lot, and requiring two would block adoption exactly
 *   where evidence is strongest. No statistic is offered: the roaster picks a
 *   past roast, reference first, and its whole actual profile travels together.
 *
 * REVIEW_FOR_CALIBRATION — exposes the calibration review, which is a claim
 *   about the PROFILE rather than one coffee, so it must span several lots.
 *   Both thresholds apply. It writes nothing; approveCalibration does.
 *
 * Thresholds are product policy, not a statistical result. Neither is a
 * visibility gate: thin evidence renders under both actions.
 */
const canOfferCalibration = (g: EvidenceGroup) =>
  g.n >= SUGGESTION_MIN_ROASTS && g.distinctLots >= SUGGESTION_MIN_LOTS;
```

- [ ] **Step 4: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Separate plan adoption from calibration review"
```

---

## Phase D — Selection, and the decision record

### Task 13: Process classification, extensible

- [ ] **Step 1: Write the failing test**

```ts
  it("splits an anaerobic natural across both dimensions", () => {
    expect(classifyProcess("Anaerobic Natural"))
      .toEqual({ baseProcess: "NATURAL", traits: [{ type: "ANAEROBIC" }] });
  });
  it("keeps an anaerobic washed with the washed coffees", () => {
    expect(classifyProcess("Anaerobic Washed").baseProcess).toBe("WASHED");
  });
  it("leaves a bare Anaerobic without a base process", () => {
    expect(classifyProcess("Anaerobic"))
      .toEqual({ baseProcess: "UNKNOWN_OTHER", traits: [{ type: "ANAEROBIC" }] });
  });
  it("does not claim a plain natural was conventionally fermented", () => {
    expect(classifyProcess("Natural")).toEqual({ baseProcess: "NATURAL", traits: [] });
  });
  it("stores a method nobody has named, without a schema change", () => {
    expect(classifyProcess("72 h xyz-pressure enzymatic fermentation")).toEqual({
      baseProcess: "UNKNOWN_OTHER",
      traits: [
        { type: "EXTENDED_FERMENTATION", label: "72 h" },
        { type: "OTHER", label: "xyz-pressure enzymatic fermentation" }],
    });
  });
  it("keeps the original text verbatim", () => {
    expect(lotFrom("72 h xyz-pressure enzymatic fermentation").originalProcessText)
      .toBe("72 h xyz-pressure enzymatic fermentation");
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/entities/green-lot/process-classification.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write it**

```ts
/**
 * Free-text process, normalised into a base process and a LIST of traits.
 *
 * Anaerobic is a treatment that coexists with a base process, not a peer of
 * washed and natural. One flat bucket would file an anaerobic natural beside an
 * anaerobic washed, and those do not behave alike in the drum.
 *
 * An EMPTY trait list means nothing was stated — never "conventional".
 * OTHER + label stores a method nobody has named yet. Unknown traits are
 * stored, displayed, contribute nothing automatic, and never block roasting.
 *
 * originalProcessText is never replaced.
 */
```

- [ ] **Step 4: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Classify process into a base and an extensible trait list"
```

---

### Task 14: The selection, and the decision record

- [ ] **Step 1: Write the failing test**

```ts
  it("chooses a charge for a coffee it has never roasted", () => {
    const r = selectFirstRoast({ lot: denseWetWashed, profileId: "m10-900", history: [] });
    expect(r.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(r.finalChargeBias).toBe("STRONGER");
    expect(r.resolvedCharge).toEqual(profileAt(900).charge.STRONGER.value);
  });

  it("carries each step's TRIGGER through the resolution unchanged", () => {
    // A resolved plan must be self-contained. If the trigger only lived in
    // run-sheet display code, rewriting that code would change what an old
    // saved plan meant, and a copied reference could not say what fired it.
    const s = resolvePlan({ profile, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: OMNI, machine: M10 });
    expect(stepById(s.resolvedSequence, "s4").trigger).toMatchObject({ kind: "ROAST_EVENT", event: "TURNING_POINT" });
    expect(stepById(s.resolvedSequence, "s3").trigger).toMatchObject({ kind: "TIME_WINDOW" });
    expect(stepById(s.resolvedSequence, "s15").trigger).toMatchObject({ afterSeconds: { value: 20 } });
  });

  it("validates every sensor trigger against the selected machine", () => {
    const bad = withTrigger(profile, "s5",
      { kind: "SENSOR_VALUE", sensorId: "inletProbe", unit: "CELSIUS", value: sourced(120, "STARTING_GUESS") });
    expect(() => resolvePlan({ profile: bad, chargeBias: "STANDARD", earlyEnergyBias: "STANDARD", cupGoal: OMNI, machine: M10 }))
      .toThrow(/inletProbe/);
  });

  it("resolves the same bias to different numbers on different profiles", () => {
    const a = selectFirstRoast({ lot: denseWetWashed, profileId: "m10-600", history: [] });
    const b = selectFirstRoast({ lot: denseWetWashed, profileId: "m10-1000", history: [] });
    expect(a.finalChargeBias).toBe(b.finalChargeBias);
    expect(a.resolvedCharge).toEqual(profileAt(600).charge.STRONGER.value);
    expect(b.resolvedCharge).toEqual(profileAt(1000).charge.STRONGER.value);
  });

  it("lets two distinct lots correct the green choice", () => {
    const r = selectFirstRoast({ lot: dense832, profileId: "m10-800", history: twoLotsStandard });
    expect(r.basis.kind).toBe("GREEN_RULE_WITH_HISTORY");
    expect(r.finalChargeBias).toBe("STANDARD");
    expect(r.historyVotes).toHaveLength(2);
  });

  it("copies what the reference DID, not what it planned", () => {
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: [
      { ...batch21, isReference: true,
        plan: { controlSteps: [{ stepId: "s13", stage: "Approaching FC", atSeconds: 460, setpoints: [] }] },
        corrections: [{ kind: "STEP_TIMING_CHANGE", stepId: "s13", deltaSeconds: 20 }] }]});
    expect(stepById(r.resolvedSequence, "s13").atSeconds).toBe(480);
    expect(r.plan.corrections ?? []).toEqual([]);
  });

  it("does not re-run the green rule once the lot has a reference", () => {
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: withReference });
    expect(r.basis.kind).toBe("COPIED_FROM_REFERENCE");
    expect(r.reasons).toBeUndefined();
  });

  it("asks which to build on when several roasts are approved with no reference", () => {
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: threeApprovedNoReference });
    expect(r.basis.kind).toBe("SEVERAL_APPROVED_CHOOSE_ONE");
    expect(r.choices).toHaveLength(3);
    expect(r.resolvedSequence).toBeUndefined();     // no basis was chosen
  });

  // ---- The same-lot branch, all five outcomes. See first-roast-selection.md §2.1.

  it("builds roast #2 from the last roast plus the one accepted change", () => {
    // Branch 4: nothing cupped, nothing approved, but the roaster accepted a
    // change. This is ordinary controlled iteration and it must NOT fall
    // through to "choose something".
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: [
      { ...batch21, verdict: "NOT_YET_CUPPED", isReference: false, corrections: [],
        advisorState: "ACCEPTED", acceptedChange: { kind: "CHARGE_DELTA_C", value: -2 } }]});
    expect(r.basis.kind).toBe("COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE");
    expect(r.basis.sourceRoastId).toBe(batch21.id);
    expect(r.appliedChange).toEqual({ kind: "CHARGE_DELTA_C", value: -2 });
    expect(r.reasons).toBeUndefined();              // the green rule did not run
  });

  it("does NOT silently re-run the green rule when nothing is suitable", () => {
    // Branch 5. The lot HAS been roasted. Answering with a rule that has never
    // seen it, while its own roasts sit unread on the screen, is the failure.
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: [
      { ...batch21, verdict: "NOT_YET_CUPPED", isReference: false, advisorState: "PROPOSED" }]});
    expect(r.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
    expect(r.basis.kind).not.toBe("GREEN_RULE_ONLY");
    expect(r.resolvedSequence).toBeUndefined();
    expect(r.history).toHaveLength(1);              // shown, not hidden
  });

  it("offers exactly two named actions, and takes neither by itself", () => {
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: nothingSuitable });
    expect(r.actions.map((a) => a.kind))
      .toEqual(["BUILD_ON_ROAST", "START_FRESH_FROM_PROFILE"]);
  });

  it("runs the green rule only once the roaster explicitly starts fresh", () => {
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: nothingSuitable,
                                 explicitAction: { kind: "START_FRESH_FROM_PROFILE" } });
    expect(r.basis.kind).toBe("GREEN_RULE_ONLY");
    expect(r.basis.chosenByUser).toBe(true);        // labelled as the choice it was
  });

  it("never promotes an unjudged roast to reference on the roaster's behalf", () => {
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: nothingSuitable });
    expect(historyOf(kenya).some((x) => x.isReference)).toBe(false);
  });

  it("refuses to build on a roast whose corrections were never recorded", () => {
    // null is "nobody recorded whether it ran clean" — not "it ran clean".
    // An unknown deviation history cannot be materialised into a sequence.
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: [
      { ...batch21, verdict: "APPROVED", corrections: null }]});
    expect(r.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
    expect(r.history[0].unusableBecause).toMatch(/corrections were not recorded/i);
  });

  it("refuses to build on a roast carrying an OTHER correction", () => {
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: [
      { ...batch21, verdict: "APPROVED",
        corrections: [{ kind: "OTHER", note: "opened the drum for a bit" }] }]});
    expect(r.basis.kind).toBe("SAME_LOT_NOTHING_SUITABLE");
    expect(r.history[0].unusableBecause).toMatch(/cannot be applied automatically/i);
  });

  it("treats [] as a positive fact and builds on it happily", () => {
    const r = selectFirstRoast({ lot: kenya, profileId: "m10-800", history: [
      { ...batch21, verdict: "APPROVED", isReference: true, corrections: [] }]});
    expect(r.basis.kind).toBe("COPIED_FROM_REFERENCE");
  });

  it("does not plan at all on a machine with no heuristic configured", () => {
    const r = selectFirstRoast({ lot: denseWetWashed, machine: M2_CONFIG, profileId: null, history: [] });
    expect(r.basis.kind).toBe("NO_HEURISTIC_CONFIGURED");
    expect(r.resolvedSequence).toBeUndefined();
  });

  it("records everything needed to explain the plan years later", () => {
    const r = selectFirstRoast({ lot: denseWetWashed, profileId: "m10-800", history: [] });
    expect(r.record).toMatchObject({
      heuristicId: "generic-v1",
      machineBatchProfileId: "m10-800",
      profileRevision: expect.any(Number),
      featuresUsed: expect.any(Object),
      featuresIgnored: expect.any(Array),
      initialChargeBias: "STRONGER",
      finalChargeBias: "STRONGER",
    });
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/roasts/lib/first-roast-selection.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the selection**

```ts
/**
 * Which plan to open on, and why.
 *
 * The two halves behave differently ON PURPOSE:
 *
 *   THIS lot's history CHANGES the plan. Once a roast of this coffee on this
 *   profile is judged worth repeating, the next plan starts from that roast —
 *   by copying ONE roast, never averaging several. Three roasts of a lot are
 *   three experiments; their mean is a curve nobody ran.
 *
 *   OTHER lots choose an INTENTION, never a number. The green rule picks the
 *   biases and other lots may correct them by vote, but nothing numeric crosses
 *   a lot or a profile.
 *
 * THE SAME-LOT BRANCH, in order. First match wins. Three earlier statements of
 * this disagreed with each other; this is the single definition.
 *
 *   1 COPIED_FROM_REFERENCE                  explicit reference → its EXECUTED sequence
 *   2 COPIED_FROM_ONLY_APPROVED              exactly one approved → its EXECUTED sequence
 *   3 SEVERAL_APPROVED_CHOOSE_ONE            no basis; the roaster names one
 *   4 COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE  nothing approved, but a mechanically
 *                                            valid previous roast carries an
 *                                            EXPLICITLY ACCEPTED change → that
 *                                            executed sequence + the change
 *   5 SAME_LOT_NOTHING_SUITABLE              no basis; show the history and wait
 *
 * Branch 4 is controlled iteration BEFORE cupping — ordinary roast #2 — and it
 * is why 3 and 5 do not swallow every uncupped lot.
 *
 * MECHANICALLY VALID means: it has a resolved control sequence, it reached
 * drop, its corrections are [] or [...] and never null, and every correction
 * applies deterministically by stepId. A roast failing any of these is SHOWN,
 * with the reason it cannot be built on.
 *
 * BRANCHES 3 AND 5 PRODUCE NO PLAN, AND THAT IS THE POINT. Two things they must
 * never do: promote an unjudged roast to reference (the roaster decides what is
 * worth building on — recency and score are not that decision), and behave as
 * though the coffee had never been roasted (falling back to generic-v1 would
 * answer a question about THIS lot with a rule that has never seen it, while
 * the lot's own roasts sit unread on the screen).
 *
 * They offer two explicit actions instead: BUILD_ON_ROAST { roastId }, which
 * copies like branch 1 or 2, and START_FRESH_FROM_PROFILE, which runs
 * generic-v1 and LABELS IT as the deliberate choice it was. Either is a
 * recorded action with a name on it. Neither happens by default.
 *
 * NO_HEURISTIC_CONFIGURED is a sixth, earlier outcome: the machine or profile
 * has no rule (Task 1), so nothing is generated at all. Roasts still log.
 *
 * Otherwise every branch produces a complete executable plan. None returns a
 * temperature: they return biases, and the profile owns the numbers.
 */
export function selectFirstRoast(input: SelectInput): Selection
```

- [ ] **Step 4: Materialise the executed sequence**

```ts
/**
 * old plan + deterministic corrections = the executed sequence.
 *
 * What earned a roast its reference flag is the COMBINATION. Copying the old
 * plan alone would discard the adjustment that made it work:
 *   old plan     cut heat at 7:40
 *   correction   STEP_TIMING_CHANGE s13 +20s
 *   executed     cut heat at 8:00   ← what the new plan must say
 *
 * Applied by stepId, never stage text. The new plan carries no corrections of
 * its own — a correction is a deviation FROM a plan, and this is now the plan.
 * OTHER is never materialised; it returns in needsConfirmation.
 */
```

- [ ] **Step 5: Write the "why this plan" card**

Renders `basis`, the decision rows including zero-step ones, the context lines, the
lot votes with their cited batches, and the resolved numbers with their sources.
Worked examples: `first-roast-selection.md` §4b.

- [ ] **Step 6: Run and commit**

```bash
pnpm verify
git add -A && git commit -m "Choose the first roast, record why, and resolve it on the profile"
```

---

### Task 15: Retire "heat tolerance"

**A deletion with a replacement**, not a rename. Tasks 3d–3e provide it.

| Was | Is |
|---|---|
| `GreenLot.heatTolerance` — user asserts High/Medium/Low | `chargeBias` — the rule reads density |
| `GreenLot.toleranceConfidence` — user rates their own guess | gone; no guess to rate |
| one axis for charge *and* energy | `chargeBias` and `earlyEnergyBias`, decided separately |

The single field could not describe a coffee wanting a gentle charge but strong
early energy — a real combination it silently flattened.

- [ ] **Step 1: Write the failing test**

```ts
  it("asks the roaster to classify nothing about the bean", () => {
    render(<GreenLotSheet lot={lot} />);
    expect(screen.queryByLabelText(/heat tolerance/i)).toBeNull();
    expect(screen.queryByLabelText(/confidence/i)).toBeNull();
  });
  it("keeps a manual override, labelled as adjusted", async () => {
    const { user } = renderPlanStep();
    await user.selectOptions(screen.getByLabelText(/first charge/i), "GENTLER");
    expect(screen.getByText(/adjusted by hand/i)).toBeVisible();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/features/green-lots` — FAIL, the fields render.

- [ ] **Step 3: Remove the fields**

Across schema, `GreenLot`, `RoastPlan`, lot editor, plan step, comparison strip,
run sheet, and the worklist's "Re-check bean hardness" panel — which becomes
*this lot's roasts disagree with its neighbours*.

- [ ] **Step 4: Update the three documents that still teach the old vocabulary**

Grep first — `grep -rn -i "heat tolerance" docs/` — and fix every hit. Three
files, and it is not one edit repeated:

1. **`docs/SYSTEM.md`** — five places. §2's vocabulary row defining the term,
   §2's charge-consequence sentence, §5's "heat tolerance sets charge and
   drying", §6's *Re-check heat tolerance* worklist panel, and §8's note on
   what the backend spec predates. The first four describe behaviour this task
   deletes; rewrite them around `chargeBias` and `earlyEnergyBias`.

2. **`docs/design/roast-log.dc.html`** — the claim that *heat, air and drum are
   fixed for the M10*, at lines 864 and 2006 (a static footer and a template
   string; both render). The machine model contradicts it — a machine declares
   its own channels, and six batch profiles hold six sets of numbers. Reword to
   say the values come from the batch profile.

3. **`docs/HANDOFF.md`** — lines 58, 63 and 112. This one reads backwards if
   left alone: its table exists to say the *old* design doc was wrong and
   "heat tolerance" is right. After this task that claim inverts. Keep the
   table as the historical record it is, and mark those rows as superseded by
   this task rather than silently editing what a past document said.

Any of the three left alone and the documents disagree with the code.

- [ ] **Step 5: Run and commit**

```bash
pnpm codegen && pnpm verify
git add -A && git commit -m "Retire heat tolerance in favour of two decided biases"
```

---

## Self-review

**Model consistency.** Grep this plan for `BatchLine`, `BATCH_LINE_SIZES`,
`SEEDED_LINES`, `HEAT_INCREMENT`, `AIR_INCREMENT`, `DRUM_INCREMENT`,
`RAISE_HEAT`, `HOLD_AIR`, `CHANGED_DRUM`, `MATCHING_POLICY`, `RANK_BY`,
`rankNeighbours`, `advisory`: **none appears in a task body.** One model.

**Spec coverage.** `machine-model.md` §2 model → Tasks 1–3. §2 sensors → 1.
§2 `resolvePlan()` → 3h, 3i. §3 boundary → 3f. §3 null profile → 3g. §4
heuristic id and capability → 1, 3, 3d, 14. §5 calibration → 3b. §6 versioning
→ 3, 14. §7 renames → throughout. `first-roast-selection.md` §1 → 13. §2.1 five
branches → 14. §2.2 → 10. §3 → 3d. §4 eligibility and stored bias → 3e, 10.
§4b → 14. `roasting-baseline.md` §1 → 0, 5. §2 → 1, 3. §3 layer 3 → 3i. §4 →
14. §5 → 9. §9 → 11. §10 → 12. §11 → 15.

**Acceptance criteria with tests.** Machine boundary (3f) · no drum channel (2,
6, 8) · two energy channels (2, 6) · unknown process (13) · versioned heuristic
(3d, 14) · plan retains its inputs (14) · same-lot strongest (14) · new coffee
gets a real recommendation (14) · profile-resolved biases (14) · protected
promotion (3b) · one vote per lot (3e) · sensor validated (1) · one resolution
order (3h) · goals move targets not steps (3h, 3i) · a machine may log without
planning (1, 14) · profile never inferred from a weight (3i).

**Verified against the machine.** Heat 5, airflow 5, drum 10 RPM, drum range
unverified and left null. The earlier "seven unreachable airflow values" finding
was wrong and is withdrawn — every existing value is valid and none was changed.

**Seventh-revision contracts, each with tests.** Per-axis vote eligibility with
the green rule's own bands as the relevance boundary (3d, 3e, 10) · vote
read from a stored bias (3e) · five same-lot branches (14) · early energy as a
patch (3, 3h) · cup goal moves targets only (3h, 3i) · every setpoint reachable
or the resolution fails (3h) · the plan snapshot survives a later profile edit
(3h) · sensor existence and unit (1) · 598 g does not become `m10-600` (3g) ·
a machine with no heuristic generates nothing (1, 14).

**What is deliberately left empirical.** Whether `generic-v1` actually chooses
good first roasts on the M10. The bands in §3 of `first-roast-selection.md` are
authored coffee-heuristic policy, every decision records the features and version that
produced it, and the answer comes from accumulated outcomes — not from another
revision of this plan.
