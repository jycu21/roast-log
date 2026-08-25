/**
 * A roasting machine. Extends what this repo has always called `Roaster`.
 *
 * heat/air/drum are NOT domain fields — they are three channels this particular
 * machine happens to expose. A fluid-bed roaster has no agitation channel and a
 * gas roaster measures energy in kPa; both must be representable without a
 * schema change. See docs/machine-model.md §2.
 */

export const CHANNEL_ROLES = [
  "ENERGY_INPUT",
  "AIRFLOW",
  "AGITATION",
  "OTHER",
] as const;
export type ChannelRole = (typeof CHANNEL_ROLES)[number];

export const CHANNEL_UNITS = [
  "PERCENT",
  "RPM",
  "KPA",
  "CELSIUS",
  "OTHER",
] as const;
export type ChannelUnit = (typeof CHANNEL_UNITS)[number];

export const MACHINE_TRAIT_TYPES = [
  "ELECTRIC",
  "GAS",
  "RADIANT",
  "INFRARED",
  "CONVECTIVE",
  "HOT_AIR",
  "FLUID_BED",
  "DIRECT_FIRE",
  "INDIRECT",
  "HYBRID",
  "OTHER",
] as const;
export type MachineTraitType = (typeof MACHINE_TRAIT_TYPES)[number];

export const SENSOR_KINDS = [
  "BEAN_TEMP",
  "ENVIRONMENT_TEMP",
  "INLET_TEMP",
  "EXHAUST_TEMP",
  "DRUM_TEMP",
  "AMBIENT_TEMP",
  "OTHER",
] as const;
export type SensorKind = (typeof SENSOR_KINDS)[number];

export type HeuristicId = string;

export interface MachineControlChannel {
  /** Stable key referenced by ControlSetpoint. Never the label. */
  id: string;
  role: ChannelRole;
  label: string;
  unit: ChannelUnit;
  unitLabel?: string;
  /** null = not verified. Never invent a range. */
  min: number | null;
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
  kind: SensorKind;
  unit: ChannelUnit;
  unitLabel?: string;
}

/**
 * Traits are a LIST with an OTHER escape hatch, not one exclusive enum — the
 * M10 is genuinely electric AND direct-fire AND convective, and a single value
 * would lose two of the three.
 */
export interface MachineTrait {
  type: MachineTraitType;
  /** Required when type is OTHER. */
  label?: string;
}

/** A number with the measurement it belongs to. See docs/machine-model.md §2. */
export interface ChargeTarget {
  sensorId: string;
  value: number;
  unit: ChannelUnit;
}

export interface Machine {
  id?: string;
  name: string;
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
  /**
   * LEGACY free text, e.g. "Fluid-bed / drum hybrid". Display fallback only —
   * never matching, control logic or heuristic choice.
   */
  legacyTypeText?: string | null;
  active: boolean;
}

/** The minimum a profile must expose for the capability question. */
export interface HeuristicBearingProfile {
  /** NULL means INHERIT from the machine — see canGenerateFirstRoastPlan. */
  firstRoastHeuristicId: HeuristicId | null;
}

export const channel = (
  machine: Pick<Machine, "controlChannels">,
  channelId: string,
): MachineControlChannel => {
  const found = machine.controlChannels.find((c) => c.id === channelId);
  if (!found) throw new Error(`no channel "${channelId}" on this machine`);
  return found;
};

/**
 * The epsilon is not decoration. A 0.1 kPa gas channel gives
 * (2.9 - 0) / 0.1 === 28.999999999999996 in IEEE 754, and an exact test would
 * reject a setting the machine can actually produce. (3.2 / 0.1 happens to
 * land exactly on 32, which is why picking an example at random proves
 * nothing — the failure is real but sparse.)
 */
export const isReachable = (
  ch: Pick<MachineControlChannel, "min" | "max" | "increment">,
  value: number | null,
): boolean => {
  if (value == null) return true;
  if (ch.min != null && value < ch.min) return false;
  if (ch.max != null && value > ch.max) return false;
  const steps = (value - (ch.min ?? 0)) / ch.increment;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
};

export const assertValidTrait = (trait: MachineTrait): void => {
  if (trait.type === "OTHER" && !trait.label?.trim())
    throw new Error("a trait of type OTHER needs a label");
};

/**
 * A charge target pointing at a probe the machine does not have is a number
 * with no meaning — and it looks exactly like a number with one. Throw at
 * configuration time; never coerce to the first available sensor, and never
 * convert units, because a unit mismatch means one side was recorded wrongly
 * and quietly fixing it destroys the evidence that it happened.
 */
export const assertValidChargeTarget = (
  machine: Pick<Machine, "sensors"> & { name?: string },
  target: ChargeTarget,
): void => {
  const sensor = machine.sensors.find((s) => s.id === target.sensorId);
  if (!sensor)
    throw new Error(
      `${machine.name ?? "this machine"} has no sensor "${target.sensorId}"`,
    );
  if (sensor.unit !== target.unit)
    throw new Error(
      `charge target unit ${target.unit} does not match sensor ${sensor.id} (${sensor.unit})`,
    );
};

/**
 * `profile.firstRoastHeuristicId === null` means INHERIT, so a profile cannot
 * opt out while its machine opts in. No such case exists; if one arises, that
 * is a deliberate change to make, not a behaviour to discover by accident.
 */
export const effectiveHeuristicId = (
  machine: Pick<Machine, "firstRoastHeuristicId">,
  profile: HeuristicBearingProfile | null,
): HeuristicId | null =>
  profile?.firstRoastHeuristicId ?? machine.firstRoastHeuristicId;

/**
 * Existing as a Machine is not a claim that the app can plan on it. Both halves
 * are required — a configured profile AND a selected heuristic — and each fails
 * for its own honest reason.
 */
export const canGenerateFirstRoastPlan = (
  machine: Pick<Machine, "firstRoastHeuristicId">,
  profile: HeuristicBearingProfile | null,
): boolean => profile != null && effectiveHeuristicId(machine, profile) != null;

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
export const M10_CONFIG: Machine = {
  name: "Kaleido M10",
  manufacturer: "Kaleido",
  model: "Sniper M10",
  nominalCapacityMinG: 300,
  nominalCapacityMaxG: 1200,
  heatingTraits: [
    { type: "ELECTRIC" },
    { type: "DIRECT_FIRE" },
    { type: "CONVECTIVE" },
  ],
  firstRoastHeuristicId: "generic-v1",
  controlChannels: [
    { id: "heater", role: "ENERGY_INPUT", label: "Heat", unit: "PERCENT", min: 0, max: 100, increment: 5, ordinal: 1 },
    { id: "airflow", role: "AIRFLOW", label: "Air", unit: "PERCENT", min: 0, max: 100, increment: 5, ordinal: 2 },
    { id: "drum", role: "AGITATION", label: "Drum", unit: "RPM", min: null, max: null, increment: 10, ordinal: 3 },
  ],
  sensors: [
    { id: "beadProbe", label: "Bead probe", kind: "BEAN_TEMP", unit: "CELSIUS" },
  ],
  active: true,
};

/**
 * The M2 and the P12 get a null heuristic because NOBODY HAS AUTHORED A PROFILE
 * OR CHOSEN A RULE FOR THEM — not because of anything about sample roasters or
 * gas drums. An M2 silently inheriting generic-v1 would resolve its biases
 * against numbers nobody has ever measured on an M2.
 *
 * Both stay active. Roasts log on them today and must keep logging.
 */
export const M2_CONFIG: Machine = {
  name: "Kaleido M2",
  manufacturer: "Kaleido",
  model: "Sniper M2",
  nominalCapacityMinG: 50,
  nominalCapacityMaxG: 200,
  heatingTraits: [{ type: "ELECTRIC" }, { type: "CONVECTIVE" }],
  firstRoastHeuristicId: null,
  controlChannels: [],
  sensors: [],
  legacyTypeText: "Sample roaster",
  active: true,
};

export const PROBAT_P12_CONFIG: Machine = {
  name: "Probat P12",
  manufacturer: "Probat",
  model: "P12",
  nominalCapacityMinG: 2000,
  nominalCapacityMaxG: 12000,
  heatingTraits: [{ type: "GAS" }, { type: "DIRECT_FIRE" }],
  firstRoastHeuristicId: null,
  controlChannels: [],
  sensors: [],
  legacyTypeText: "Gas drum",
  active: true,
};
