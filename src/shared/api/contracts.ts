import { z } from "zod";

/**
 * The wire contract, once, shared by client and handler.
 *
 * These replace the GraphQL schema plus generated types plus query documents
 * with one artefact that is also a runtime validator. The point is not that
 * Zod is nicer than codegen — it is that there is a single place to read what
 * an endpoint accepts, and the same object enforces it at the boundary.
 *
 * NOTHING HERE KNOWS ANYTHING ABOUT ROASTING. These describe transport shapes;
 * the rules live in the domain modules and are not restated.
 */

/** Where every route in this contract hangs. One string, one owner. */
export const API_PATH_ROOT = "/api";

export const BiasSchema = z.enum(["GENTLER", "STANDARD", "STRONGER"]);

export const CupGoalSchema = z.enum([
  "CLARITY",
  "FRUITY_BLACK",
  "OMNI",
  "BODY_BLACK",
  "MILK",
]);

export const NumberSourceSchema = z.enum([
  "MACHINE_DEFAULT",
  "STARTING_GUESS",
  "COPIED_FROM_ROAST",
  "MEASURED",
  "ADJUSTED",
  "CALCULATED",
]);

export const ChannelUnitSchema = z.enum([
  "PERCENT",
  "RPM",
  "KPA",
  "CELSIUS",
  "OTHER",
]);

export const MachineControlChannelSchema = z.object({
  id: z.string(),
  role: z.enum(["ENERGY_INPUT", "AIRFLOW", "AGITATION", "OTHER"]),
  label: z.string(),
  unit: ChannelUnitSchema,
  unitLabel: z.string().optional(),
  /** Null means NOT VERIFIED. Never an invented range. */
  min: z.number().nullable(),
  max: z.number().nullable(),
  increment: z.number(),
  ordinal: z.number().int(),
});

export const MachineSensorSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum([
    "BEAN_TEMP",
    "ENVIRONMENT_TEMP",
    "INLET_TEMP",
    "EXHAUST_TEMP",
    "DRUM_TEMP",
    "AMBIENT_TEMP",
    "OTHER",
  ]),
  unit: ChannelUnitSchema,
  unitLabel: z.string().optional(),
});

export const MachineTraitSchema = z.object({
  type: z.enum([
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
  ]),
  label: z.string().optional(),
});

export const MachineSchema = z.object({
  id: z.string(),
  name: z.string(),
  manufacturer: z.string(),
  model: z.string(),
  nominalCapacityMinG: z.number(),
  nominalCapacityMaxG: z.number(),
  heatingTraits: z.array(MachineTraitSchema),
  /** Null means this machine generates no first-roast plans. It still logs. */
  firstRoastHeuristicId: z.string().nullable(),
  legacyTypeText: z.string().nullable(),
  active: z.boolean(),
  controlChannels: z.array(MachineControlChannelSchema),
  sensors: z.array(MachineSensorSchema),
  /** Optional selection hint only. It never chooses a batch profile. */
  lastUsedAt: z.string().nullable(),
  /** Derived from logged roasts. Never maintained by the client. */
  roastCount: z.number().int().nonnegative(),
});

/** Omitted leaves the stored value; explicit null clears it. */
const optionalNullableText = z.string().nullable().optional();

/**
 * Adding a machine to the catalogue.
 *
 * `typeText` is what the Roasters table shows under Type. Authored machines get
 * it from their configuration; a machine somebody adds here has none, so this
 * is the only place the fact can come from.
 *
 * Everything else a Machine carries — capacity, heating traits, control
 * channels, sensors, the first-roast heuristic — stays AUTHORED. Those are
 * claims about how a machine behaves, and a text field would let anyone assert
 * a heat channel this app then plans against. A machine added here logs roasts
 * and does not plan; `firstRoastHeuristicId: null` already says exactly that.
 */
export const CreateMachineRequestSchema = z.object({
  name: z.string().min(1),
  typeText: optionalNullableText,
});

/** Editing one. Omitted leaves what the server holds; see the lot patch note. */
export const PatchMachineRequestSchema = z
  .object({
    name: z.string().min(1).optional(),
    typeText: optionalNullableText,
    /** Retiring and restoring. A retired machine stays on the roasts it ran. */
    active: z.boolean().optional(),
  })
  .strict();

export const DeleteMachineResponseSchema = z.object({
  deletedMachineId: z.string(),
});

export const MachineBatchProfileSummarySchema = z.object({
  id: z.string(),
  machineId: z.string(),
  /** Display and input context. NOT identity — `id` is. */
  nominalBatchSizeG: z.number().int(),
  revision: z.number().int(),
  firstRoastHeuristicId: z.string().nullable(),
});

const sourced = <T extends z.ZodType>(value: T) =>
  z.object({ value: value.nullable(), source: NumberSourceSchema });

export const RangeSchema = z.object({ min: z.number(), max: z.number() });

export const ChargeTargetSchema = z.object({
  sensorId: z.string(),
  value: z.number(),
  unit: ChannelUnitSchema,
});

export const StepTriggerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("TIME"), atSeconds: sourced(z.number()) }),
  z.object({ kind: z.literal("TIME_WINDOW"), seconds: sourced(RangeSchema) }),
  z.object({
    kind: z.literal("SENSOR_VALUE"),
    sensorId: z.string(),
    unit: ChannelUnitSchema,
    value: sourced(z.number()),
  }),
  z.object({
    kind: z.literal("SENSOR_WINDOW"),
    sensorId: z.string(),
    unit: ChannelUnitSchema,
    range: sourced(RangeSchema),
  }),
  z.object({
    kind: z.literal("ROAST_EVENT"),
    event: z.enum([
      "TURNING_POINT",
      "DRY_END",
      "FIRST_CRACK_START",
      "SECOND_CRACK_START",
      "DROP",
    ]),
    afterSeconds: sourced(z.number()).optional(),
  }),
  z.object({
    kind: z.literal("PHASE_FRACTION"),
    phase: z.enum(["DRYING", "MAILLARD", "DEVELOPMENT"]),
    fraction: sourced(z.number()),
  }),
  z.object({ kind: z.literal("MANUAL_CUE"), label: z.string() }),
]);

const ProfileControlStepSchema = z.object({
  stepId: z.string(),
  stage: z.string(),
  trigger: StepTriggerSchema,
  setpoints: z.array(
    z.object({ channelId: z.string(), value: sourced(z.number()) }),
  ),
});

const SequencePatchSchema = z.object({
  setpointOverrides: z.array(
    z.object({
      stepId: z.string(),
      channelId: z.string(),
      value: sourced(z.number()),
    }),
  ),
  triggerOverrides: z.array(
    z.object({ stepId: z.string(), trigger: StepTriggerSchema }),
  ),
});

const BatchPriorModelRefSchema = z.object({ id: z.string(), version: z.string() });
const BatchPriorAuthoredTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("CHARGE_TARGET"), bias: BiasSchema, value: ChargeTargetSchema }),
  z.object({
    kind: z.literal("PROFILE_RANGE"),
    field: z.enum(["dryingSeconds", "maillardSeconds"]),
    value: RangeSchema,
  }),
  z.object({
    kind: z.literal("PROFILE_SCALAR"),
    field: z.enum([
      "turningPointSeconds",
      "turningPointTempC",
      "dryEndTempC",
      "firstCrackTempC",
    ]),
    value: z.number(),
  }),
  z.object({
    kind: z.literal("BASE_SETPOINT"),
    stepId: z.string(),
    channelId: z.string(),
    value: z.number().nullable(),
  }),
  z.object({
    kind: z.literal("EARLY_ENERGY_SETPOINT"),
    bias: BiasSchema,
    stepId: z.string(),
    channelId: z.string(),
    value: z.number().nullable(),
  }),
  z.object({ kind: z.literal("BASE_TRIGGER"), stepId: z.string(), value: StepTriggerSchema }),
  z.object({
    kind: z.literal("EARLY_ENERGY_TRIGGER"),
    bias: BiasSchema,
    stepId: z.string(),
    value: StepTriggerSchema,
  }),
]);
const BatchPriorMaterializationSchema = z.object({
  model: BatchPriorModelRefSchema,
  machineId: z.string(),
  machineBatchProfileId: z.string(),
  profileRevisionAtMaterialization: z.number().int(),
  nominalBatchSizeG: z.number().int(),
  materializedAt: z.string(),
  reasons: z.array(z.object({
    reasonId: z.enum([
      "M10_V1_CHARGE_BY_NOMINAL_LOAD",
      "M10_V1_HEATER_BY_NOMINAL_LOAD",
      "M10_V1_SOAK_BY_NOMINAL_LOAD",
      "M10_V1_TP_BY_NOMINAL_LOAD",
      "M10_V1_PHASES_BY_NOMINAL_LOAD",
      "M10_V1_EARLY_ENERGY_ONE_INCREMENT",
      "M10_V1_RETAIN_AUTHORED_TRIGGERS",
      "M10_V1_RETAIN_AUTHORED_AIRFLOW",
      "M10_V1_RETAIN_AUTHORED_DRUM",
      "M10_V1_RETAIN_PROBE_EVENT_EXPECTATIONS",
    ]),
    reason: z.string(),
    source: z.literal("STARTING_GUESS"),
    targets: z.array(BatchPriorAuthoredTargetSchema),
    inputFields: z.tuple([z.literal("machine"), z.literal("nominalBatchSizeG")]),
  })).min(1),
});

const BatchPriorProfileStateSchema = z.object({
  materialization: BatchPriorMaterializationSchema,
  adoptionHistory: z.array(z.object({
    from: BatchPriorModelRefSchema,
    to: BatchPriorModelRefSchema,
    nominalBatchSizeG: z.number().int(),
    adoptedAt: z.string(),
    kind: z.literal("FULL_REPLACEMENT"),
  })),
});

/**
 * The complete mutable profile read by the planning UI.
 *
 * The summary endpoint is enough to draw batch-size choices. Once one is
 * selected, every numeric leaf comes from this contract; the client must never
 * regenerate authored starting profiles and thereby hide calibration writes.
 */
export const MachineBatchProfileSchema = MachineBatchProfileSummarySchema.extend({
  /** Null for profiles materialised before versioned priors existed. */
  batchPrior: BatchPriorProfileStateSchema.nullable(),
  charge: z.object({
    GENTLER: sourced(ChargeTargetSchema),
    STANDARD: sourced(ChargeTargetSchema),
    STRONGER: sourced(ChargeTargetSchema),
  }),
  baseSequence: z.array(ProfileControlStepSchema),
  earlyEnergy: z.object({
    GENTLER: SequencePatchSchema,
    STANDARD: SequencePatchSchema,
    STRONGER: SequencePatchSchema,
  }),
  dryingSeconds: sourced(RangeSchema),
  maillardSeconds: sourced(RangeSchema),
  developmentSeconds: sourced(RangeSchema),
  deltaBtC: sourced(RangeSchema),
  turningPointSeconds: sourced(z.number()),
  turningPointTempC: sourced(z.number()),
  dryEndTempC: sourced(z.number()),
  firstCrackTempC: sourced(z.number()),
});

/**
 * Addresses ONE number. The container is part of the address: after early
 * energy became a patch, `s6 / heater` names two different values.
 */
export const CalibrationTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("PROFILE_FIELD"), field: z.string() }),
  z.object({ kind: z.literal("CHARGE"), bias: BiasSchema }),
  z.object({
    kind: z.literal("BASE_SETPOINT"),
    stepId: z.string(),
    channelId: z.string(),
  }),
  z.object({
    kind: z.literal("EARLY_ENERGY_SETPOINT"),
    bias: BiasSchema,
    stepId: z.string(),
    channelId: z.string(),
  }),
  z.object({ kind: z.literal("BASE_TRIGGER_VALUE"), stepId: z.string() }),
]);

/** A profile value is a scalar or a range, depending on which one it is. */
export const CalibrationValueSchema = z.union([z.number(), RangeSchema]);

export const EvidenceReviewedSchema = z.object({
  measurement: z.string(),
  n: z.number().int(),
  distinctLots: z.number().int(),
  values: z.array(z.number()),
});

/**
 * The ONLY request that may produce a MACHINE_DEFAULT.
 *
 * `revision` is required and not optional: an approval against a profile that
 * has since moved is rejected rather than overwriting, because two people
 * reading the same review may have been reading two different profiles.
 */
export const ApproveCalibrationRequestSchema = z.object({
  revision: z.number().int(),
  target: CalibrationTargetSchema,
  proposedValue: CalibrationValueSchema,
  evidenceReviewed: EvidenceReviewedSchema,
});

export const CalibrationRecordSchema = z.object({
  profileId: z.string(),
  fromRevision: z.number().int(),
  toRevision: z.number().int(),
  target: CalibrationTargetSchema,
  /** Readable once targets point deep into sequences and patches. */
  targetPath: z.string(),
  previousValue: CalibrationValueSchema.nullable(),
  previousSource: z.string(),
  approvedValue: CalibrationValueSchema,
  approvedSource: z.literal("MACHINE_DEFAULT"),
  evidenceReviewed: EvidenceReviewedSchema,
  approvedByUserAt: z.string(),
});

export const ApproveCalibrationResponseSchema = z.object({
  profile: MachineBatchProfileSchema,
  record: CalibrationRecordSchema,
});

/**
 * Declared here rather than beside the core roast models: plan resolution reads
 * it too, to keep fixtures and unverified imports out of numeric evidence.
 */
export const SourceClassificationSchema = z.enum([
  "REAL_ARTIFACT",
  "MANUALLY_ATTESTED_REAL",
  "DEMO_FIXTURE",
  "GENERATED_EXAMPLE",
  "UNVERIFIED_HISTORICAL",
]);

export const ResolvePlanActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("BUILD_ON_ROAST"), roastId: z.string().min(1) }),
  /**
   * A roast of ANOTHER coffee, chosen by hand as a starting hypothesis.
   *
   * An id, never a roast. Everything the server needs is loaded from the store
   * and re-validated there; the client's choice is a request, not authority.
   */
  z.object({ kind: z.literal("USE_STARTING_POINT"), roastId: z.string().min(1) }),
  z.object({ kind: z.literal("START_FRESH_FROM_PROFILE") }),
]);

export const StartingPointsRequestSchema = z.object({
  machineBatchProfileId: z.string().min(1),
  greenLotId: z.string().min(1),
});

/**
 * What the app can honestly say about this coffee's history.
 *
 * Four separately-checkable flags, and the lot's exact process label. There is
 * no "process family" here and never will be: the app can prove it has not
 * roasted the label "Red Honey", and it cannot prove anything at all about how
 * Red Honey relates to Honey.
 */
const StartingPointHistorySchema = z.object({
  processLabel: z.string().nullable(),
  processRoastedBefore: z.boolean(),
  processRoastedOnThisProfile: z.boolean(),
  lotRoastedBefore: z.boolean(),
  lotRoastedOnThisProfile: z.boolean(),
});

/** Transparent reasons. Quantities and flags only — never a similarity score. */
const StartingPointFactSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("REFERENCE_ROAST") }),
  z.object({ kind: z.literal("APPROVED") }),
  z.object({ kind: z.literal("SAME_EXACT_PROCESS") }),
  z.object({
    kind: z.literal("DENSITY_DIFFERENCE"),
    deltaGramsPerLitre: z.number(),
  }),
  z.object({ kind: z.literal("MOISTURE_DIFFERENCE"), deltaPct: z.number() }),
]);

const SequenceBasisSchema = z.enum(["EXECUTED", "PLANNED"]);

export const ResolvePlanRequestSchema = z.object({
  machineBatchProfileId: z.string().min(1),
  greenLotId: z.string().min(1),
  cupGoal: CupGoalSchema,
  action: ResolvePlanActionSchema.optional(),
});

const FeatureValueSchema = z.object({ name: z.string(), value: z.number() });
const DecisionRowSchema = z.object({
  signal: z.string(),
  detail: z.string(),
  band: z.enum(["LOW", "MID", "HIGH"]).nullable(),
  step: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
});

const SelectionBasisSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("COPIED_FROM_REFERENCE"), sourceRoastId: z.string() }),
  z.object({ kind: z.literal("COPIED_FROM_ONLY_APPROVED"), sourceRoastId: z.string() }),
  z.object({ kind: z.literal("COPIED_FROM_USER_CHOICE"), sourceRoastId: z.string() }),
  z.object({
    kind: z.literal("COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE"),
    sourceRoastId: z.string(),
  }),
  z.object({
    kind: z.literal("MANUAL_STARTING_POINT"),
    sourceRoastId: z.string(),
  }),
  z.object({ kind: z.literal("SEVERAL_APPROVED_CHOOSE_ONE") }),
  z.object({ kind: z.literal("SAME_LOT_NOTHING_SUITABLE") }),
  z.object({ kind: z.literal("GREEN_RULE_ONLY"), chosenByUser: z.boolean() }),
  z.object({ kind: z.literal("GREEN_RULE_WITH_HISTORY"), chosenByUser: z.boolean() }),
  z.object({ kind: z.literal("NO_HEURISTIC_CONFIGURED") }),
]);

const DecisionRecordSchema = z.object({
  batchPrior: BatchPriorProfileStateSchema.nullable(),
  heuristicId: z.string().nullable(),
  heuristicVersion: z.string().nullable(),
  machineBatchProfileId: z.string().nullable(),
  profileRevision: z.number().int().nullable(),
  cupGoal: z.string(),
  featuresUsed: z.array(FeatureValueSchema),
  featuresIgnored: z.array(FeatureValueSchema),
  chargeRows: z.array(DecisionRowSchema),
  earlyEnergyRows: z.array(DecisionRowSchema),
  context: z.array(z.string()),
  initialChargeBias: BiasSchema.nullable(),
  initialEarlyEnergyBias: BiasSchema.nullable(),
  finalChargeBias: BiasSchema.nullable(),
  finalEarlyEnergyBias: BiasSchema.nullable(),
});

const ResolvedStepSchema = z.object({
  stepId: z.string(),
  stage: z.string(),
  trigger: StepTriggerSchema,
  setpoints: z.array(z.object({ channelId: z.string(), value: z.number().nullable() })),
});

const ResolvedSourceSchema = z.object({
  stepId: z.string(),
  channelId: z.string(),
  source: NumberSourceSchema,
  fromBias: BiasSchema.optional(),
});

const CueInputSchema = z.object({
  name: z.string(),
  value: z.union([z.number(), RangeSchema]),
  source: NumberSourceSchema,
});

const ResolvedCueSchema = z.object({
  stepId: z.string(),
  kind: z.enum(["TEMPERATURE", "SECONDS_AFTER_EVENT"]),
  sensorId: z.string().optional(),
  value: z.number().optional(),
  event: z.enum([
    "TURNING_POINT",
    "DRY_END",
    "FIRST_CRACK_START",
    "SECOND_CRACK_START",
    "DROP",
  ]).optional(),
  seconds: RangeSchema.optional(),
  source: NumberSourceSchema,
  inputs: z.array(CueInputSchema),
});

export const ResolvedPlanSchema = z.object({
  resolvedSequence: z.array(ResolvedStepSchema),
  resolvedCharge: ChargeTargetSchema,
  resolvedChargeSource: NumberSourceSchema,
  resolvedTargets: z.object({
    dryingSeconds: RangeSchema.nullable(),
    maillardSeconds: RangeSchema.nullable(),
    developmentSeconds: RangeSchema.nullable(),
    deltaBtC: RangeSchema.nullable(),
    sources: z.object({
      dryingSeconds: NumberSourceSchema,
      maillardSeconds: NumberSourceSchema,
      developmentSeconds: NumberSourceSchema,
      deltaBtC: NumberSourceSchema,
    }),
  }),
  resolvedSources: z.array(ResolvedSourceSchema),
  resolvedCues: z.array(ResolvedCueSchema),
  thermalExpectations: z.object({
    turningPointSeconds: sourced(z.number()),
    turningPointTempC: sourced(z.number()),
    dryEndTempC: sourced(z.number()),
    firstCrackTempC: sourced(z.number()),
  }),
  machineSnapshot: z.object({
    name: z.string(),
    controlChannels: z.array(MachineControlChannelSchema),
    sensors: z.array(MachineSensorSchema),
  }),
  profileRevision: z.number().int(),
  heuristicId: z.string(),
  heuristicVersion: z.string(),
});

const AxisEligibilitySchema = z.object({
  measurement: z.enum(["densityGramsPerLitre", "moisturePct"]),
  candidateValue: z.number(),
  targetValue: z.number(),
  band: z.enum(["LOW", "MID", "HIGH"]),
  heuristicId: z.string(),
  heuristicVersion: z.string(),
});

const LotVoteSchema = z.object({
  lotId: z.string(),
  roastId: z.string(),
  batch: z.string(),
  axis: z.enum(["charge", "earlyEnergy"]),
  bias: BiasSchema,
  shortlistReasons: z.array(z.string()),
  eligibility: AxisEligibilitySchema,
});

const DisplayedHistorySchema = z.object({
  lotId: z.string(),
  batch: z.string(),
  reasons: z.array(z.string()),
  chargeVoteBlockedBecause: z.string().nullable(),
  earlyEnergyVoteBlockedBecause: z.string().nullable(),
});

const HistoryCorrectionSchema = z.object({
  chargeBias: BiasSchema,
  earlyEnergyBias: BiasSchema,
  chargeVotes: z.array(LotVoteSchema),
  earlyEnergyVotes: z.array(LotVoteSchema),
  displayed: z.array(DisplayedHistorySchema),
  corrected: z.array(z.enum(["charge", "earlyEnergy"])),
  reason: z.string().nullable(),
});

const RelevantLotSchema = z.object({
  lotId: z.string(),
  name: z.string(),
  reasons: z.array(z.enum([
    "NEAREST_DENSITY",
    "NEAREST_MOISTURE",
    "SAME_BASE_PROCESS",
    "SHARED_PROCESSING_TRAITS",
  ])),
  differences: z.object({
    densityGramsPerLitre: z.number().nullable(),
    moisturePct: z.number().nullable(),
    sameBaseProcess: z.boolean(),
  }),
  mayVoteOnCharge: z.boolean(),
  mayVoteOnEarlyEnergy: z.boolean(),
  band: z.object({
    density: z.enum(["LOW", "MID", "HIGH"]).nullable(),
    moisture: z.enum(["LOW", "MID", "HIGH"]).nullable(),
  }),
  displayedBatch: z.string().nullable(),
  chargeVoteBlockedBecause: z.string().nullable(),
  earlyEnergyVoteBlockedBecause: z.string().nullable(),
});

const EvidenceEligibilitySchema = z.object({
  status: z.enum(["ELIGIBLE", "EXCLUDED", "NEEDS_REVIEW"]),
  reasons: z.array(z.string()),
});

/**
 * One roast the operator could borrow, with enough on it to judge WITHOUT
 * opening the roast.
 *
 * `selectable` is the server's answer, and the only thing the UI may attach an
 * action to. A row that is not selectable still appears — a 600 g roast the
 * operator is hunting for should be findable and labelled, not silently
 * absent — but it carries a reason instead of a button.
 */
export const StartingPointCandidateSchema = z.object({
  roastId: z.string(),
  batch: z.string(),
  roastDate: z.string(),
  lotId: z.string(),
  lotName: z.string(),
  /** The lot's own words, verbatim. The operator decides what they mean. */
  process: z.string().nullable(),
  machineBatchProfileId: z.string().nullable(),
  densityGramsPerLitre: z.number().nullable(),
  moisturePct: z.number().nullable(),
  cuppingVerdict: z.string(),
  isReference: z.boolean(),
  cupGoal: z.string().nullable(),
  sequenceBasis: SequenceBasisSchema,
  technicalEligibility: EvidenceEligibilitySchema,
  sourceClassification: SourceClassificationSchema,
  selectable: z.boolean(),
  notSelectableBecause: z.string().nullable(),
  facts: z.array(StartingPointFactSchema),
});

export const StartingPointsResponseSchema = z.object({
  machineBatchProfileId: z.string(),
  greenLotId: z.string(),
  history: StartingPointHistorySchema,
  candidates: z.array(StartingPointCandidateSchema),
});

/**
 * The borrowed basis, snapshotted by value into the accepted plan.
 *
 * It records ONE claim: a human chose this roast as a starting point. It does
 * not record, and cannot be made to record, that two processes are equivalent,
 * that the source roast is now a reference for this coffee, or that anything
 * about this coffee has been approved.
 */
const ManualStartingPointSchema = z.object({
  sourceRoastId: z.string(),
  sourceBatch: z.string(),
  sourceRoastDate: z.string(),
  sourceLotId: z.string(),
  sourceLotName: z.string(),
  sourceProcess: z.string().nullable(),
  sourceMachineBatchProfileId: z.string(),
  sourceProfileRevision: z.number().int(),
  sourceCupGoal: z.string().nullable(),
  sourceClassification: SourceClassificationSchema,
  borrowedSequenceBasis: SequenceBasisSchema,
  sourceTechnicalEligibility: EvidenceEligibilitySchema,
  chosenManually: z.literal(true),
});

const StartingPointStateSchema = z.object({
  offerable: z.boolean(),
  history: StartingPointHistorySchema,
  chosen: ManualStartingPointSchema.nullable(),
});

export const ResolvePlanResponseSchema = z.object({
  status: z.enum(["RESOLVED", "NEEDS_USER_CHOICE", "PLANNING_UNAVAILABLE"]),
  machineBatchProfileId: z.string(),
  profileRevision: z.number().int(),
  cupGoal: CupGoalSchema,
  basis: SelectionBasisSchema,
  machineSnapshot: z.object({
    name: z.string(),
    controlChannels: z.array(MachineControlChannelSchema),
    sensors: z.array(MachineSensorSchema),
  }),
  decision: DecisionRecordSchema,
  relevantLots: z.array(RelevantLotSchema),
  historyVotes: z.object({
    charge: z.array(LotVoteSchema),
    earlyEnergy: z.array(LotVoteSchema),
  }),
  historyCorrection: HistoryCorrectionSchema.nullable(),
  sameLotHistory: z.array(z.object({
    roastId: z.string(),
    batch: z.string(),
    machineBatchProfileId: z.string().nullable(),
    cuppingVerdict: z.string(),
    isReference: z.boolean(),
    usable: z.boolean(),
    unusableBecause: z.string().nullable(),
    technicalEligibility: EvidenceEligibilitySchema,
  })),
  choices: z.array(z.object({ roastId: z.string(), batch: z.string() })).nullable(),
  actions: z.array(z.object({ kind: z.string(), label: z.string() })),
  appliedChange: z.object({ kind: z.string(), value: z.number() }).nullable(),
  sameLotPlanBasis: z.object({
    kind: z.string(),
    sourceRoastId: z.string(),
    sourceBatch: z.string(),
    sourceProfileRevision: z.number().int(),
    sourceCupGoal: z.string(),
    sequenceBasis: z.enum(["PLANNED", "EXECUTED"]).optional(),
  }).nullable(),
  /**
   * Absent on every plan snapshot accepted before this field existed.
   *
   * `.default(null)` rather than a bare `.nullable()` because the whole resolve
   * response is stored verbatim as the immutable accepted plan, and those
   * stored rows are read back by the planner on every subsequent resolve. A
   * required key here would make historical plans unparseable, which is a
   * strictly worse outcome than a missing field reading as "no borrowed basis"
   * — which is exactly what it means.
   */
  startingPoint: StartingPointStateSchema.nullable().default(null),
  resolvedPlan: ResolvedPlanSchema.nullable(),
  planningUnavailableBecause: z.string().nullable(),
});

/* -- Core roast REST read/write models ----------------------------------- */

export const EventCaptureSourceSchema = z.enum([
  "CAPTURED_LIVE",
  "ENTERED_AFTERWARD",
  "IMPORTED_ARTIFACT",
  /** Pre-event-schema timing whose observation semantics cannot be recovered. */
  "LEGACY_UNVERIFIED",
]);

/** Sources accepted from ordinary callers. Legacy provenance is migration-only. */
export const RecordableEventCaptureSourceSchema = z.enum([
  "CAPTURED_LIVE",
  "ENTERED_AFTERWARD",
  "IMPORTED_ARTIFACT",
]);

const RoastStatusSchema = z.enum(["DRAFT", "RESTING", "READY", "CUPPED", "ABORTED"]);
const CuppingVerdictSchema = z.enum(["NOT_YET_CUPPED", "APPROVED", "REJECTED"]);
const RoastExecutionSchema = z.enum(["CLEAN", "STALLED"]);

export const RoastLotSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  origin: z.string().nullable(),
  process: z.string().nullable(),
  processSlug: z.string().nullable(),
});

export const RoastMachineSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
});

const DerivedRoastMetricsSchema = z.object({
  weightLossPct: z.number().nullable(),
  developmentSeconds: z.number().int().nullable(),
  totalSeconds: z.number().int().nullable(),
  dtrPct: z.number().nullable(),
  deltaBtC: z.number().nullable(),
});

const TimingProjectionSchema = z.object({
  firstCrackSeconds: z.number().int().nonnegative().nullable(),
  firstCrackSource: EventCaptureSourceSchema.nullable(),
  dropSeconds: z.number().int().nonnegative().nullable(),
  dropSource: EventCaptureSourceSchema.nullable(),
});

const RoastCupSummarySchema = z.object({ total: z.number() }).nullable();

export const RoastListRowSchema = z.object({
  id: z.string(),
  batch: z.string(),
  roastDate: z.string(),
  status: RoastStatusSchema,
  greenLot: RoastLotSummarySchema,
  roaster: RoastMachineSummarySchema.nullable(),
  machineBatchProfileId: z.string().nullable(),
  greenInGrams: z.number().int().nullable(),
  roastedOutGrams: z.number().int().nullable(),
  turningPointSeconds: z.number().int().nullable(),
  dryEndSeconds: z.number().int().nullable(),
  chargeTempC: z.number().nullable(),
  timing: TimingProjectionSchema,
  metrics: DerivedRoastMetricsSchema,
  sourceClassification: SourceClassificationSchema,
  cupping: RoastCupSummarySchema,
  cuppingVerdict: CuppingVerdictSchema,
  isReference: z.boolean(),
});

/* -- Green lots ----------------------------------------------------------- */

/**
 * Aggregates over a lot's roasts. DERIVED ON READ, never stored.
 *
 * Same rule as every other derived number here (§6): a stored average goes
 * stale the moment a cupping is corrected, and nothing tells you it has.
 */
export const GreenLotStatsSchema = z.object({
  roastCount: z.number().int().nonnegative(),
  scoredCount: z.number().int().nonnegative(),
  /** Null until something is scored — not zero, which reads as a bad lot. */
  averageScore: z.number().nullable(),
  bestScore: z.number().nullable(),
  bestBatch: z.string().nullable(),
  /** Half the range of scored totals. Meaningless with one score, so null. */
  spread: z.number().nullable(),
  lastRoastedAt: z.string().nullable(),
});

/**
 * A green lot, as the one authority holds it.
 *
 * `densityGramsPerLitre` and `moisturePct` are the load-bearing fields: the
 * planner reads them, and until this contract existed the lots screen read a
 * different copy of them. NULL MEANS UNMEASURED — never a mid band, never a
 * value inferred from origin or process.
 *
 * It extends the roast list's lot summary rather than restating it, so lot
 * identity has one definition wherever it appears.
 */
export const GreenLotSchema = RoastLotSummarySchema.extend({
  producer: z.string().nullable(),
  variety: z.string().nullable(),
  altitude: z.string().nullable(),
  arrivalDate: z.string().nullable(),
  /** Authoritative remaining green weight. Roast creation adjusts it. */
  remainingGrams: z.number().int().nonnegative(),
  densityGramsPerLitre: z.number().int().nullable(),
  moisturePct: z.number().nullable(),
  stats: GreenLotStatsSchema,
});

export const GreenLotSortFieldSchema = z.enum([
  "NAME",
  "ORIGIN",
  "PROCESS",
  "ROAST_COUNT",
  "SCORED_COUNT",
  "SPREAD",
  "AVERAGE_SCORE",
]);

export const GreenLotSortSchema = z.object({
  field: GreenLotSortFieldSchema,
  direction: z.enum(["ASC", "DESC"]),
});

/**
 * The known processes, carried beside the lots.
 *
 * It travels with both reads because the sheet needs it in both states — the
 * edit form has a lot to load, the create form has nothing — and a second
 * round trip for six words is worse than a field.
 */
export const GreenLotListResponseSchema = z.object({
  lots: z.array(GreenLotSchema),
  processVocabulary: z.array(z.string()),
});

export const GreenLotDetailResponseSchema = z.object({
  lot: GreenLotSchema,
  processVocabulary: z.array(z.string()),
});

/* -- Current work and attention ------------------------------------------ */

export const CurrentWorkKindSchema = z.enum([
  "ADD_DETAILS",
  "WAIT",
  "CUP_NOW",
]);

const WorklistLotSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const CurrentWorkItemSchema = z.object({
  id: z.string(),
  kind: CurrentWorkKindSchema,
  note: z.string(),
  roast: z.object({
    id: z.string(),
    batch: z.string(),
    greenLot: WorklistLotSchema,
  }),
});

export const CupReferenceWorkItemSchema = z.object({
  id: z.string(),
  batch: z.string(),
  roastDate: z.string(),
  /** Null means the required observed events were not captured. */
  dtrPct: z.number().nullable(),
  /** Set by hand. Null stays unassessed. */
  execution: RoastExecutionSchema.nullable(),
  cuppingVerdict: CuppingVerdictSchema,
  greenLot: WorklistLotSchema,
});

export const ToleranceRecheckSchema = z.object({
  greenLot: WorklistLotSchema,
  missedCount: z.number().int().positive(),
  worstDryDeltaSeconds: z.number().int(),
});

/**
 * The server-owned answer to "what needs attention now?" One coherent read,
 * derived from the durable core roast, event, work-item and accepted-plan rows.
 */
export const WorklistProjectionSchema = z.object({
  workItems: z.array(CurrentWorkItemSchema),
  attention: z.object({
    cupReferenceRoasts: z.array(CupReferenceWorkItemSchema),
    recheckTolerance: z.array(ToleranceRecheckSchema),
  }),
});

export const CreateGreenLotRequestSchema = z.object({
  name: z.string().min(1),
  origin: optionalNullableText,
  producer: optionalNullableText,
  variety: optionalNullableText,
  altitude: optionalNullableText,
  arrivalDate: optionalNullableText,
  process: optionalNullableText,
  densityGramsPerLitre: z.number().int().positive().nullable().optional(),
  moisturePct: z.number().nonnegative().nullable().optional(),
  remainingGrams: z.number().int().nonnegative().optional(),
});

/**
 * Editing a lot. OMITTED AND NULL MEAN DIFFERENT THINGS, deliberately.
 *
 * Omitted is "leave what the server holds"; explicit null is "clear this
 * reading". The distinction is what stops a form that does not show stock from
 * zeroing it — `remainingGrams` cannot even be nulled here, because inventory
 * is derived from roasts and a lot sheet is not where it gets corrected to
 * nothing.
 */
export const PatchGreenLotRequestSchema = z.object({
  name: z.string().min(1).optional(),
  origin: optionalNullableText,
  producer: optionalNullableText,
  variety: optionalNullableText,
  altitude: optionalNullableText,
  arrivalDate: optionalNullableText,
  process: optionalNullableText,
  densityGramsPerLitre: z.number().int().positive().nullable().optional(),
  moisturePct: z.number().nonnegative().nullable().optional(),
  remainingGrams: z.number().int().nonnegative().optional(),
}).strict();

const FacetValueSchema = z.object({
  value: z.string(),
  label: z.string(),
  count: z.number().int().nonnegative(),
});

export const RoastFacetsRestSchema = z.object({
  lots: z.array(FacetValueSchema),
  processes: z.array(FacetValueSchema),
  roasters: z.array(FacetValueSchema),
  origins: z.array(FacetValueSchema),
  batchSizes: z.array(FacetValueSchema),
  statuses: z.array(FacetValueSchema),
});

export const RoastListResponseSchema = z.object({
  totalCount: z.number().int().nonnegative(),
  unfilteredCount: z.number().int().nonnegative(),
  pageInfo: z.object({
    hasNextPage: z.boolean(),
    endCursor: z.string().nullable(),
  }),
  rows: z.array(RoastListRowSchema),
  facets: RoastFacetsRestSchema,
});

export const RoastListRequestSchema = z.object({
  filter: z.object({
    query: z.string().nullable().optional(),
    status: z.array(RoastStatusSchema).nullable().optional(),
    lotSlugs: z.array(z.string()).nullable().optional(),
    processSlugs: z.array(z.string()).nullable().optional(),
    roasterIds: z.array(z.string()).nullable().optional(),
    origins: z.array(z.string()).nullable().optional(),
    batchSizeGrams: z.array(z.number().int()).nullable().optional(),
    roastedFrom: z.string().nullable().optional(),
    roastedTo: z.string().nullable().optional(),
  }).optional(),
  sort: z.object({
    field: z.enum(["ROAST_DATE", "BEAN", "DTR", "WEIGHT_LOSS", "SCORE"]),
    direction: z.enum(["ASC", "DESC"]),
  }).optional(),
  first: z.number().int().positive().max(100).optional(),
  after: z.string().optional(),
});

const PlanRangeViewSchema = z.object({
  low: z.string(),
  high: z.string(),
  display: z.string(),
});

export const RoastPlanViewSchema = z.object({
  chargeBias: BiasSchema,
  cupGoal: CupGoalSchema,
  chargeTempC: PlanRangeViewSchema,
  drying: PlanRangeViewSchema,
  maillard: PlanRangeViewSchema,
  firstCrackProjected: PlanRangeViewSchema,
  development: PlanRangeViewSchema,
  deltaBtC: PlanRangeViewSchema,
  referenceRoast: z.object({
    id: z.string(),
    batch: z.string(),
    greenLot: RoastLotSummarySchema,
    timing: TimingProjectionSchema,
    turningPointSeconds: z.number().int().nullable(),
    dryEndSeconds: z.number().int().nullable(),
    chargeTempC: z.number().nullable(),
    firstCrackTempC: z.number().nullable(),
    dropTempC: z.number().nullable(),
  }).nullable(),
});

export const AcceptedRoastPlanSnapshotSchema = z.object({
  /** Full immutable response accepted by the operator; never re-resolved. */
  resolution: ResolvePlanResponseSchema,
  /** Exact editable/display fields shown when the response was accepted. */
  display: z.object({
    chargeBias: BiasSchema,
    cupGoal: CupGoalSchema,
    chargeTempC: z.object({ low: z.string(), high: z.string() }),
    drying: z.object({ low: z.string(), high: z.string() }),
    maillard: z.object({ low: z.string(), high: z.string() }),
    development: z.object({ low: z.string(), high: z.string() }),
    deltaBtC: z.object({ low: z.string(), high: z.string() }),
    referenceRoastId: z.string().nullable(),
  }),
  acceptedAt: z.string(),
}).superRefine((value, context) => {
  if (value.resolution.status !== "RESOLVED" || value.resolution.resolvedPlan === null)
    context.addIssue({
      code: "custom",
      message: "Only a fully resolved plan can be accepted and persisted.",
      path: ["resolution"],
    });
});

/** The eleven structured outcomes, in the domain's own order. */
export const CuppingOutcomeSchema = z.enum([
  "ASHY",
  "BAKED",
  "BITTER_FINISH",
  "FLAT",
  "GRASSY",
  "HARSH_ACIDITY",
  "MUTED_SWEETNESS",
  "ROASTY",
  "SWEET_AND_CLEAR",
  "THIN_BODY",
  "UNDERDEVELOPED",
]);

export const RoastCuppingDetailSchema = z.object({
  fragranceAroma: z.number(),
  flavour: z.number(),
  aftertaste: z.number(),
  acidity: z.number(),
  body: z.number(),
  balance: z.number(),
  overall: z.number(),
  judgedTotal: z.number(),
  baseScore: z.number(),
  total: z.number(),
  cuppedAt: z.string().nullable(),
  // The domain's vocabulary, not free text: a picker wrote these, and typing
  // them as strings is what let an outcome reach the UI it cannot render.
  primaryOutcome: CuppingOutcomeSchema.nullable(),
  secondaryOutcome: CuppingOutcomeSchema.nullable(),
  versusPrevious: z.enum(["BETTER", "SAME", "WORSE"]).nullable(),
}).nullable();

export const RoastDetailRestSchema = RoastListRowSchema.extend({
  turningPointTempC: z.number().nullable(),
  dryEndTempC: z.number().nullable(),
  firstCrackTempC: z.number().nullable(),
  dropTempC: z.number().nullable(),
  plannedGreenInGrams: z.number().int().nullable(),
  execution: RoastExecutionSchema.nullable(),
  savedPlan: AcceptedRoastPlanSnapshotSchema.nullable(),
  plan: RoastPlanViewSchema.nullable(),
  curvePhotoUrl: z.string().nullable(),
  notes: z.string().nullable(),
  tastingNotes: z.array(z.string()),
  cupping: RoastCuppingDetailSchema,
  siblings: z.array(RoastListRowSchema),
});

export const CreateRoastRequestSchema = z.object({
  greenLotId: z.string().nullable(),
  newLotName: z.string().nullable(),
  roasterId: z.string().nullable(),
  machineBatchProfileId: z.string().nullable(),
  roastDate: z.string(),
  greenInGrams: z.number().int().positive().nullable(),
  curvePhotoUrl: z.string().nullable(),
  plan: AcceptedRoastPlanSnapshotSchema.nullable().optional(),
}).superRefine((value, context) => {
  if ((value.greenLotId === null) === (value.newLotName === null))
    context.addIssue({
      code: "custom",
      message: "Exactly one of greenLotId or newLotName is required.",
      path: ["greenLotId"],
    });
  if (value.plan && value.plan.resolution.machineBatchProfileId !== value.machineBatchProfileId)
    context.addIssue({
      code: "custom",
      message: "The accepted plan must name the selected batch profile.",
      path: ["plan"],
    });
});

export const CreateRoastResponseSchema = z.object({
  roast: RoastDetailRestSchema,
  affected: z.object({
    greenLotRemainingGrams: z.number().int().nonnegative(),
    machineLastUsedAt: z.string().nullable(),
    removedWorkItemId: z.string().nullable(),
    createdWorkItemId: z.string().nullable(),
  }),
});

/** Explicit optional fields preserve omitted versus explicit null. */
export const PatchRoastRequestSchema = z.object({
  greenLotId: z.string().optional(),
  roasterId: z.string().nullable().optional(),
  machineBatchProfileId: z.string().nullable().optional(),
  roastDate: z.string().optional(),
  status: RoastStatusSchema.optional(),
  greenInGrams: z.number().int().positive().nullable().optional(),
  roastedOutGrams: z.number().int().positive().nullable().optional(),
  chargeTempC: z.number().nullable().optional(),
  turningPointSeconds: z.number().int().nonnegative().nullable().optional(),
  turningPointTempC: z.number().nullable().optional(),
  dryEndSeconds: z.number().int().nonnegative().nullable().optional(),
  dryEndTempC: z.number().nullable().optional(),
  firstCrackTempC: z.number().nullable().optional(),
  dropTempC: z.number().nullable().optional(),
  curvePhotoUrl: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
}).strict();

export const RoastContextSchema = z.object({
  nextBatch: z.string(),
  lots: z.array(RoastLotSummarySchema.extend({ remainingGrams: z.number().int() })),
  machines: z.array(RoastMachineSummarySchema.extend({ active: z.boolean() })),
});

/**
 * A roast milestone — an ACTUAL OBSERVATION, timestamped when the operator saw
 * it happen.
 *
 * `FIRST_CRACK_START` is SUSTAINED first crack, the name planning and
 * development semantics already use. The isolated early pops are a separate
 * milestone because they are a separate observation: one is "it has begun", the
 * other is "it has settled", and development is measured from the second.
 *
 * Advancing the run sheet's guide cursor is NOT on this list and never will be.
 * The guide is navigation; only these are evidence.
 */
export const RoastMilestoneSchema = z.enum([
  "CHARGE",
  "DRY_END",
  "FIRST_ISOLATED_CRACK",
  "FIRST_CRACK_START",
  "DROP",
  "ABORT",
]);

/**
 * How the observation reached the record.
 *
 * Retrospective capture is NORMAL, not an error — the operator will sometimes
 * be holding a drum lever when the crack starts. What must never happen is the
 * two being indistinguishable afterwards.
 */
export const AbortReasonSchema = z.enum([
  "MACHINE_PROBLEM",
  "WRONG_COFFEE",
  "EXECUTION_ISSUE",
  "OPERATOR_CHOICE",
  "OTHER",
]);

/**
 * A reading off a named probe, in that probe's own unit.
 *
 * The same shape a charge target uses, and for the same reason: 196° on a bead
 * probe is not 196° on an inlet probe. A bare `valueC` would bake one probe on
 * one machine into the wire format.
 *
 * ONLY EVER PRESENT BECAUSE SOMEONE TYPED IT. Nothing here is inferred from
 * elapsed time, and nothing is read out of an image.
 */
export const SensorObservationSchema = z.object({
  sensorId: z.string(),
  value: z.number(),
  unit: ChannelUnitSchema,
});

/**
 * One captured milestone.
 *
 * `occurredAt` is when it HAPPENED; `recordedAt` is when it was WRITTEN. They
 * are equal for a live mark and differ for one entered afterwards, which is
 * what lets the detail view say which it was instead of guessing.
 */
const RoastEventBaseSchema = z.object({
  id: z.string(),
  roastId: z.string(),
  milestone: RoastMilestoneSchema,
  /**
   * Seconds from CHARGE. SERVER-DERIVED — the client sends a wall-clock time
   * and never an offset. Null before a CHARGE exists to measure from, which
   * only ABORT can be.
   */
  recordedAt: z.string(),
  /** Last correction time. Null until PATCH changes the observation. */
  correctedAt: z.string().nullable(),
  /** Explicit retraction preserves the observation while removing it from projections. */
  retractedAt: z.string().nullable().optional(),
  /** Empty when nothing was read. Never populated by inference. */
  observations: z.array(SensorObservationSchema),
  abortReason: AbortReasonSchema.nullable(),
  note: z.string().nullable(),
});

/**
 * An ordinary observation. Its offset is owned by the server and is derived
 * from the persisted CHARGE occurrence; callers never provide it directly.
 */
export const ObservedRoastEventSchema = RoastEventBaseSchema.extend({
  atSeconds: z.number().int().nullable(),
  occurredAt: z.string(),
  captureSource: RecordableEventCaptureSourceSchema,
  /** Immutable provenance of the original observation, retained after PATCH. */
  initialCaptureSource: RecordableEventCaptureSourceSchema,
});

/**
 * Migration-only elapsed-time evidence.
 *
 * Historical records knew an offset but not a wall-clock occurrence. Keeping
 * those as a distinct shape prevents a date, cupping time or synthetic CHARGE
 * from being mistaken for observed history.
 */
export const LegacyOffsetRoastEventSchema = RoastEventBaseSchema.extend({
  milestone: z.enum(["FIRST_CRACK_START", "DROP"]),
  atSeconds: z.number().int().nonnegative(),
  occurredAt: z.null(),
  captureSource: z.literal("LEGACY_UNVERIFIED"),
  initialCaptureSource: z.literal("LEGACY_UNVERIFIED"),
  correctedAt: z.null(),
});

/**
 * ELAPSED-ONLY EVIDENCE, REPORTED AFTERWARD.
 *
 * "First crack came 9:05 after charge" is a fact. It is the fact a roaster
 * actually holds, because the machine shows elapsed time and nobody writes down
 * that they charged at 14:37:22. Requiring an absolute moment before this could
 * be recorded did not make the record more truthful; it made a true observation
 * unrecordable, and the only way to satisfy it would have been to invent a
 * wall-clock CHARGE that nobody observed.
 *
 * So `occurredAt` is genuinely absent here — not zero, not reconstructed from
 * `now`, not derived from the roast's creation date — and `atSeconds` is the
 * authoritative claim rather than something the server worked out.
 *
 * DISTINGUISHED WITHOUT A NEW FIELD. `captureSource` already separates this
 * from LEGACY_UNVERIFIED, and a present `occurredAt` already separates a
 * wall-clock observation from an elapsed one. A `timingBasis` discriminator
 * would have restated what these two fields say between them.
 *
 * CHARGE is deliberately not in the milestone list. Charge is the origin an
 * offset is measured FROM; an elapsed-only charge would be a synthetic
 * observation of the very thing this shape exists to avoid inventing.
 */
export const ElapsedRoastEventSchema = RoastEventBaseSchema.extend({
  milestone: z.enum([
    "DRY_END",
    "FIRST_ISOLATED_CRACK",
    "FIRST_CRACK_START",
    "DROP",
  ]),
  /** The operator's own claim, not a server derivation. */
  atSeconds: z.number().int().nonnegative(),
  occurredAt: z.null(),
  captureSource: z.literal("ENTERED_AFTERWARD"),
  initialCaptureSource: z.literal("ENTERED_AFTERWARD"),
});

/**
 * Three legitimate shapes, told apart by what they actually carry.
 *
 * A plain union rather than a discriminated one: `captureSource` alone no
 * longer decides the shape, because ENTERED_AFTERWARD is legitimately either a
 * wall-clock observation or an elapsed one, and `occurredAt` is what separates
 * them.
 */
export const RoastEventSchema = z.union([
  ObservedRoastEventSchema,
  ElapsedRoastEventSchema,
  LegacyOffsetRoastEventSchema,
]);

/**
 * Recording an observation. Exactly one of two shapes, and never a blend.
 *
 * THE CLIENT CANNOT FORGE AN OFFSET ON A WALL-CLOCK OBSERVATION. A request that
 * carries `occurredAt` may not also carry `atSeconds`: for those the offset is
 * the server's arithmetic against the observed CHARGE, and accepting a
 * client-supplied one would let the two disagree with nothing to say which was
 * right. A request that carries `atSeconds` may not carry `occurredAt`, because
 * then it is not elapsed-only and there is a real moment to measure from.
 */
const WallClockRecordSchema = z.object({
  milestone: RoastMilestoneSchema,
  occurredAt: z.string(),
  atSeconds: z.undefined().optional(),
  captureSource: RecordableEventCaptureSourceSchema,
  observations: z.array(SensorObservationSchema).optional(),
  abortReason: AbortReasonSchema.nullable().optional(),
  note: z.string().nullable().optional(),
}).strict();

/** Elapsed-only, and therefore ENTERED_AFTERWARD by definition. */
const ElapsedRecordSchema = z.object({
  milestone: z.enum([
    "DRY_END",
    "FIRST_ISOLATED_CRACK",
    "FIRST_CRACK_START",
    "DROP",
  ]),
  occurredAt: z.null().optional(),
  atSeconds: z.number().int().nonnegative(),
  captureSource: z.literal("ENTERED_AFTERWARD"),
  observations: z.array(SensorObservationSchema).optional(),
  abortReason: AbortReasonSchema.nullable().optional(),
  note: z.string().nullable().optional(),
}).strict();

export const RecordRoastEventRequestSchema = z.union([
  WallClockRecordSchema,
  ElapsedRecordSchema,
]);

/**
 * Correcting an already-captured event. Defined for the missed-event recovery
 * work and deliberately unused by the active sheet: a control that has captured
 * a live observation is inert, and correction is a later, deliberate act.
 */
export const CorrectRoastEventRequestSchema = z.object({
  occurredAt: z.string().optional(),
  /** Only for an observation that is already elapsed-only. */
  atSeconds: z.number().int().nonnegative().optional(),
  observations: z.array(SensorObservationSchema).optional(),
  abortReason: AbortReasonSchema.nullable().optional(),
  note: z.string().nullable().optional(),
}).strict();


/* -- Empirical outcomes, deferred work and artifacts ----------------------- */

/**
 * How much a record can be trusted as evidence.
 *
 * A demo fixture and a real roast must never look alike in a list, and only the
 * transport carrying this makes that possible. The eligibility RULE lives in
 * `entities/roast/source-classification`; this only moves the value.
 */
export const DeferredWorkItemKindSchema = z.enum([
  "ATTACH_CURVE_SCREENSHOT",
  "MEASURE_ROAST_COLOUR",
  "TASTE_ROAST",
  "CONTROLLED_COMPARISON",
  "CONCLUDE_EXPERIMENT",
  "REVIEW_HISTORICAL_SOURCE_STATUS",
]);

export const DeferredWorkItemStatusSchema = z.enum([
  "PENDING",
  "COMPLETED",
  "DISMISSED",
]);

/**
 * Something worth doing later.
 *
 * `actionableAt` is the server's, and NULL means "whenever" rather than "now".
 * A tasting task planned for six days after the drop must not read as urgent
 * the moment the roast is logged, and the client has no business inventing a
 * rest duration to decide that for itself.
 */
export const DeferredWorkItemSchema = z.object({
  id: z.string(),
  kind: DeferredWorkItemKindSchema,
  status: DeferredWorkItemStatusSchema,
  createdAt: z.string(),
  actionableAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  roastId: z.string().nullable(),
  lotId: z.string().nullable(),
  experimentId: z.string().nullable(),
  note: z.string().nullable(),
});

export const RoastColourMeasurementSchema = z.object({
  id: z.string(),
  roastId: z.string(),
  value: z.number(),
  /** A named scale. No manufacturer is assumed. */
  scale: z.string(),
  device: z.string().nullable(),
  sampleForm: z.enum(["WHOLE_BEAN", "GROUND"]),
  measuredAt: z.string(),
  sourceClassification: SourceClassificationSchema,
});

export const ExperimentConclusionSchema = z.enum([
  "SUPPORTS",
  "CONTRADICTS",
  "INCONCLUSIVE",
]);

export const RoastExperimentSchema = z.object({
  id: z.string(),
  hypothesis: z.string(),
  baselineRoastId: z.string(),
  intendedChange: z.string(),
  roastId: z.string().nullable(),
  status: z.enum(["PENDING_CONCLUSION", "CONCLUDED"]),
  conclusion: ExperimentConclusionSchema.nullable(),
  conclusionNote: z.string().nullable(),
  createdAt: z.string(),
  concludedAt: z.string().nullable(),
  sourceClassification: SourceClassificationSchema,
});

/**
 * Artifact METADATA. Deliberately no parsed curve, no samples, no rate of rise
 * and no detected events — a screenshot is a reference, not a data source.
 *
 * `contentUrl` is a ROUTE, not a location: the storage key never crosses the
 * wire, so no client can ask for a path and no UI can leak one. Null means the
 * record has metadata but no stored bytes, which is what a historical import
 * looks like.
 */
export const RoastAttachmentSchema = z.object({
  id: z.string(),
  roastId: z.string(),
  kind: z.enum(["CURVE_SCREENSHOT", "ROAST_IMAGE", "OTHER"]),
  fileName: z.string(),
  mediaType: z.string(),
  byteSize: z.number().int(),
  contentHash: z.string().nullable(),
  createdAt: z.string(),
  importedAt: z.string().nullable(),
  sourceClassification: SourceClassificationSchema,
  contentUrl: z.string().nullable(),
});

/** Where an artifact's bytes are read from. One place builds this string. */
export const attachmentContentPath = (attachmentId: string): string =>
  `${API_PATH_ROOT}/attachments/${encodeURIComponent(attachmentId)}/content`;

const TechnicalDefectObservationSchema = z.object({
  type: z.enum(["SCORCHING", "TIPPING", "STALLED_EXECUTION", "OTHER"]),
  observed: z.boolean(),
  note: z.string().nullable(),
});

const ObservedPhaseMeasurementSchema = z.object({
  event: z.enum([
    "TURNING_POINT",
    "DRY_END",
    "FIRST_CRACK_START",
    "SECOND_CRACK_START",
    "DROP",
  ]),
  seconds: z.number().nullable(),
  temperatureC: z.number().nullable(),
  sensorId: z.string().nullable(),
});

/**
 * Measured and observed technical facts. NOT a quality verdict.
 *
 * A plan target miss is deliberately absent from this shape: different from
 * plan is not the same claim as bad roast, and giving the two one field is how
 * they stop being distinguishable.
 */
export const TechnicalRoastAssessmentSchema = z.object({
  assessmentState: z.enum(["NOT_ASSESSED", "PARTIAL", "COMPLETE"]),
  mechanicalValidity: z.object({
    state: z.enum(["UNKNOWN", "RECONSTRUCTABLE", "NOT_RECONSTRUCTABLE"]),
    reachedDrop: z.boolean().nullable(),
    corrections: z.enum(["NOT_RECORDED", "CONFIRMED_NONE", "RECORDED"]),
    /** Null = not assessed. [] = assessed, nothing missing. */
    missingRequiredEvents: z
      .array(
        z.enum([
          "TURNING_POINT",
          "DRY_END",
          "FIRST_CRACK_START",
          "SECOND_CRACK_START",
          "DROP",
        ]),
      )
      .nullable(),
    reasons: z.array(z.string()),
  }),
  roastExecutionValidity: z.object({
    state: z.enum(["UNKNOWN", "NO_CONCERN_RECORDED", "CONCERN_RECORDED"]),
    reasons: z.array(z.string()),
  }),
  observedDefects: z.array(TechnicalDefectObservationSchema).nullable(),
  measuredOutcomes: z.object({
    weightLossPct: z.number().nullable(),
    phaseEvents: z.array(ObservedPhaseMeasurementSchema),
  }),
  assessedAt: z.string().nullable(),
});

/** What the cup tasted of. Description, never preference. */
export const DescriptiveSensoryResultSchema = z.object({
  structuredOutcomes: z.array(z.string()),
  flavourDescriptors: z.array(z.string()),
  acidity: z.number().nullable(),
  sweetness: z.number().nullable(),
  bitterness: z.number().nullable(),
  body: z.number().nullable(),
  clarity: z.number().nullable(),
  roastiness: z.number().nullable(),
  aftertaste: z.number().nullable(),
  notes: z.string().nullable(),
});

/** Whether it was liked and whether it hit the goal. Never a score. */
export const SensoryPreferenceAssessmentSchema = z.object({
  preference: z.enum(["LIKED", "NEUTRAL", "DISLIKED"]).nullable(),
  targetFit: z.enum(["GOOD_FIT", "PARTIAL_FIT", "POOR_FIT"]).nullable(),
  worksForBlack: z.boolean().nullable(),
  worksForMilk: z.boolean().nullable(),
  approvedForRepeat: z.boolean().nullable(),
  preferredReference: z.boolean().nullable(),
  notes: z.string().nullable(),
});

const RoastCorrectionSchema = z.object({
  id: z.string(),
  kind: z.enum([
    "STEP_TIMING_CHANGE",
    "CHANNEL_SETPOINT_CHANGE",
    "DROP_TIMING_CHANGE",
    "OTHER",
  ]),
  stepId: z.string().nullable(),
  channelId: z.string().nullable(),
  deltaSeconds: z.number().nullable(),
  actualValue: z.number().nullable(),
  note: z.string().nullable(),
});

/**
 * THE THREE AXES ARE SIBLINGS, and there is deliberately no total, rank or
 * blended quality field anywhere in this shape. Technical says what was
 * measured, descriptive says what it tasted of, preference says whether it was
 * wanted. Collapsing them is how "I liked it" starts meaning "it was
 * technically correct".
 */
export const RoastEmpiricalOutcomeSchema = z.object({
  roastId: z.string(),
  sourceClassification: SourceClassificationSchema,
  execution: z.enum(["CLEAN", "STALLED"]).nullable(),
  corrections: z.array(RoastCorrectionSchema),
  technical: TechnicalRoastAssessmentSchema.nullable(),
  descriptive: DescriptiveSensoryResultSchema.nullable(),
  preference: SensoryPreferenceAssessmentSchema.nullable(),
});

export const EvaluationMethodSchema = z.enum([
  "CUPPING",
  "BREWED",
  "ESPRESSO",
  "OTHER",
]);
export const ComparisonBlindingSchema = z.enum(["BLIND", "KNOWN"]);
export const ComparisonResultSchema = z.enum([
  "PREFERRED_A",
  "PREFERRED_B",
  "NO_DIFFERENCE",
  "INCONCLUSIVE",
]);

/**
 * A comparison, carried as two roast IDs and the human's own assessment.
 *
 * No measured fact from either roast appears in this shape. Rest age is absent
 * for the same reason: it follows from the roast dates and `evaluatedAt`, all
 * three of which are already on the wire.
 */
export const RoastComparisonSchema = z.object({
  id: z.string(),
  roastAId: z.string(),
  roastBId: z.string(),
  evaluationMethod: EvaluationMethodSchema,
  blindVsKnown: ComparisonBlindingSchema,
  evaluatedAt: z.string(),
  result: ComparisonResultSchema,
  note: z.string().nullable(),
  createdAt: z.string(),
});

/** Everything Roast Detail needs about a roast beyond its plan and events. */
export const RoastReviewSchema = z.object({
  outcome: RoastEmpiricalOutcomeSchema,
  colours: z.array(RoastColourMeasurementSchema),
  attachments: z.array(RoastAttachmentSchema),
  /** The experiment this roast belongs to, if any. */
  experiment: RoastExperimentSchema.nullable(),
  workItems: z.array(DeferredWorkItemSchema),
  /** Comparisons this roast took part in, on either side. */
  comparisons: z.array(RoastComparisonSchema),
});

export const SetRoastExecutionRequestSchema = z.object({
  execution: z.enum(["CLEAN", "STALLED"]),
});

export const RecordColourRequestSchema = z.object({
  taskId: z.string(),
  value: z.number(),
  scale: z.string().min(1),
  device: z.string().nullable().optional(),
  sampleForm: z.enum(["WHOLE_BEAN", "GROUND"]),
  measuredAt: z.string(),
});

export const SaveTasteRequestSchema = z.object({
  taskId: z.string(),
  descriptive: DescriptiveSensoryResultSchema,
  preference: SensoryPreferenceAssessmentSchema,
});

export const ConcludeExperimentRequestSchema = z.object({
  /** Present only when a deferred task prompted the conclusion. */
  taskId: z.string().optional(),
  conclusion: ExperimentConclusionSchema,
  conclusionNote: z.string().nullable().optional(),
});

/**
 * The non-file half of an upload.
 *
 * Size, media type and hash are DERIVED FROM THE BYTES the server received, not
 * accepted from the caller — a client-declared length that disagrees with the
 * file is exactly the sort of metadata that later reads as evidence.
 */
export const AttachRequestSchema = z.object({
  taskId: z.string().optional(),
  kind: z.enum(["CURVE_SCREENSHOT", "ROAST_IMAGE", "OTHER"]),
});

/**
 * Defining an experiment.
 *
 * The accepted plan is authoritative and is NOT an input here: an experiment
 * describes a test built around a plan that was already resolved and accepted,
 * and describing it must never cause a re-resolution or edit a resolved value
 * to match the prose.
 *
 * `conclusionTask` is how the caller says "I will answer this later". It is
 * explicit for the same reason every other deferral is: the system does not get
 * to decide that something is outstanding on the roaster's behalf.
 */
export const CreateExperimentRequestSchema = z.object({
  hypothesis: z.string().min(1),
  baselineRoastId: z.string().min(1),
  intendedChange: z.string().min(1),
  roastId: z.string().nullable().optional(),
  conclusionTask: z
    .object({
      actionableAt: z.string().nullable().optional(),
      note: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});

/**
 * A deliberate act of classification.
 *
 * Never a side effect of editing a roast, attaching a file or recording a
 * tasting — those change what is known about a roast, not what kind of record
 * it is. The audit row below is what makes the claim traceable afterwards.
 */
export const AttestRoastSourceRequestSchema = z.object({
  classification: SourceClassificationSchema,
  note: z.string().nullable().optional(),
  /** Completes a REVIEW_HISTORICAL_SOURCE_STATUS task, when one prompted this. */
  taskId: z.string().optional(),
});

export const RoastSourceAttestationSchema = z.object({
  id: z.string(),
  roastId: z.string(),
  previousClassification: SourceClassificationSchema,
  newClassification: SourceClassificationSchema,
  changedAt: z.string(),
  note: z.string().nullable(),
});

export const AttestRoastSourceResponseSchema = z.object({
  outcome: RoastEmpiricalOutcomeSchema,
  attestation: RoastSourceAttestationSchema,
});

/**
 * Postponing something on purpose.
 *
 * Every field is one the durable work-item model already has. `actionableAt` is
 * the caller's when they supplied one and null otherwise — the server invents
 * no rest period, no tasting date and no review schedule.
 */
export const CreateWorkItemRequestSchema = z.object({
  kind: DeferredWorkItemKindSchema,
  actionableAt: z.string().nullable().optional(),
  roastId: z.string().nullable().optional(),
  lotId: z.string().nullable().optional(),
  experimentId: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
});

export const CreateComparisonRequestSchema = z.object({
  roastAId: z.string().min(1),
  roastBId: z.string().min(1),
  evaluationMethod: EvaluationMethodSchema,
  blindVsKnown: ComparisonBlindingSchema,
  evaluatedAt: z.string(),
  result: ComparisonResultSchema,
  note: z.string().nullable().optional(),
  /** Completes the CONTROLLED_COMPARISON task this was started from. */
  taskId: z.string().optional(),
});

/**
 * Is the real local API up, and which data is it serving?
 *
 * The paths are the point. The one question that matters when a roast does not
 * appear is "which database am I actually talking to" — and a health endpoint
 * that answers "ok" without saying where is a health endpoint that cannot
 * settle it. This is a single-operator local service; the location of its own
 * data is not a secret from the person who owns it.
 */
export const HealthSchema = z.object({
  status: z.literal("ok"),
  dataDir: z.string(),
  databasePath: z.string(),
  artifactRoot: z.string(),
  roasts: z.number().int().nonnegative(),
});

/* -- Recording a cupping -------------------------------------------------- */

const CupValuesSchema = z.object({
  fragranceAroma: z.number(),
  flavour: z.number(),
  aftertaste: z.number(),
  acidity: z.number(),
  body: z.number(),
  balance: z.number(),
  overall: z.number(),
});

/**
 * Approving a roast, and choosing the reference for its coffee.
 *
 * PRESENT ONLY WHEN THE OPERATOR SAID SO. Nothing derives approval from a
 * primary outcome, from a preference, or from a high score, and nothing
 * promotes an approved roast to reference on its own — those are the three
 * inferences that would quietly decide what every future plan of this coffee is
 * copied from.
 *
 * Absent means the tasting is recorded and the planning state is untouched,
 * which is the ordinary case.
 */
export const RoastApprovalSchema = z.object({
  cuppingVerdict: z.enum(["APPROVED", "REJECTED"]),
  /** True promotes this roast to THE reference for its lot. */
  isReference: z.boolean(),
});

/**
 * One tasting, written once.
 *
 * The SCA sheet is the operator's tasting surface, so this is the only route
 * that records one: the score and its outcomes, the notes, and — when the
 * operator explicitly says so — the approval and reference state that same-lot
 * planning reads. Two routes writing a tasting would be two authorities for the
 * same fact.
 */
export const RecordCuppingRequestSchema = z.object({
  score: CupValuesSchema,
  notes: z.string().nullable().optional(),
  tastingNotes: z.array(z.string()).optional(),
  primaryOutcome: CuppingOutcomeSchema,
  secondaryOutcome: CuppingOutcomeSchema.nullable().optional(),
  versusPrevious: z.enum(["BETTER", "SAME", "WORSE"]).nullable().optional(),
  approval: RoastApprovalSchema.nullable().optional(),
});

/** What a handler returns when it refuses. Never a bare string. */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.enum([
      "NOT_FOUND",
      "STALE_REVISION",
      "INVALID_TARGET",
      "INVALID_ACTION",
      "INVALID_REQUEST",
    ]),
    message: z.string(),
  }),
});

export type Machine = z.infer<typeof MachineSchema>;
export type MachineBatchProfileSummary = z.infer<
  typeof MachineBatchProfileSummarySchema
>;
export type MachineBatchProfile = z.infer<typeof MachineBatchProfileSchema>;
export type CalibrationTarget = z.infer<typeof CalibrationTargetSchema>;
export type ApproveCalibrationRequest = z.infer<
  typeof ApproveCalibrationRequestSchema
>;
export type ApproveCalibrationResponse = z.infer<
  typeof ApproveCalibrationResponseSchema
>;
export type RoastMilestone = z.infer<typeof RoastMilestoneSchema>;
export type EventCaptureSource = z.infer<typeof EventCaptureSourceSchema>;
export type AbortReason = z.infer<typeof AbortReasonSchema>;
export type SensorObservation = z.infer<typeof SensorObservationSchema>;
export type RoastEvent = z.infer<typeof RoastEventSchema>;
export type ElapsedRoastEvent = z.infer<typeof ElapsedRoastEventSchema>;
export type ObservedRoastEvent = z.infer<typeof ObservedRoastEventSchema>;
export type LegacyOffsetRoastEvent = z.infer<typeof LegacyOffsetRoastEventSchema>;
export type RecordRoastEventRequest = z.infer<
  typeof RecordRoastEventRequestSchema
>;
export type CorrectRoastEventRequest = z.infer<
  typeof CorrectRoastEventRequestSchema
>;
export type ResolvePlanRequest = z.infer<typeof ResolvePlanRequestSchema>;
export type ResolvePlanAction = z.infer<typeof ResolvePlanActionSchema>;
export type ResolvePlanResponse = z.infer<typeof ResolvePlanResponseSchema>;
export type StartingPointsRequest = z.infer<typeof StartingPointsRequestSchema>;
export type StartingPointsResponse = z.infer<typeof StartingPointsResponseSchema>;
export type StartingPointCandidate = z.infer<typeof StartingPointCandidateSchema>;
export type RoastListRow = z.infer<typeof RoastListRowSchema>;
export type RoastListResponse = z.infer<typeof RoastListResponseSchema>;
export type RoastListRequest = z.infer<typeof RoastListRequestSchema>;
export type RoastDetailRest = z.infer<typeof RoastDetailRestSchema>;
export type AcceptedRoastPlanSnapshot = z.infer<
  typeof AcceptedRoastPlanSnapshotSchema
>;
export type CreateRoastRequest = z.infer<typeof CreateRoastRequestSchema>;
export type CreateRoastResponse = z.infer<typeof CreateRoastResponseSchema>;
export type PatchRoastRequest = z.infer<typeof PatchRoastRequestSchema>;
export type RoastContext = z.infer<typeof RoastContextSchema>;
export type GreenLot = z.infer<typeof GreenLotSchema>;
export type GreenLotStats = z.infer<typeof GreenLotStatsSchema>;
export type GreenLotSort = z.infer<typeof GreenLotSortSchema>;
export type GreenLotSortField = z.infer<typeof GreenLotSortFieldSchema>;
export type GreenLotListResponse = z.infer<typeof GreenLotListResponseSchema>;
export type GreenLotDetailResponse = z.infer<typeof GreenLotDetailResponseSchema>;
export type CurrentWorkItem = z.infer<typeof CurrentWorkItemSchema>;
export type CupReferenceWorkItem = z.infer<typeof CupReferenceWorkItemSchema>;
export type ToleranceRecheck = z.infer<typeof ToleranceRecheckSchema>;
export type WorklistProjection = z.infer<typeof WorklistProjectionSchema>;
export type CreateMachineRequest = z.infer<typeof CreateMachineRequestSchema>;
export type DeleteMachineResponse = z.infer<typeof DeleteMachineResponseSchema>;
export type PatchMachineRequest = z.infer<typeof PatchMachineRequestSchema>;
export type CreateGreenLotRequest = z.infer<typeof CreateGreenLotRequestSchema>;
export type PatchGreenLotRequest = z.infer<typeof PatchGreenLotRequestSchema>;
export type SourceClassification = z.infer<typeof SourceClassificationSchema>;
export type DeferredWorkItem = z.infer<typeof DeferredWorkItemSchema>;
export type DeferredWorkItemKind = z.infer<typeof DeferredWorkItemKindSchema>;
export type RoastColourMeasurement = z.infer<typeof RoastColourMeasurementSchema>;
export type RoastExperiment = z.infer<typeof RoastExperimentSchema>;
export type ExperimentConclusion = z.infer<typeof ExperimentConclusionSchema>;
export type RoastAttachment = z.infer<typeof RoastAttachmentSchema>;
export type RoastEmpiricalOutcome = z.infer<typeof RoastEmpiricalOutcomeSchema>;
export type RoastReview = z.infer<typeof RoastReviewSchema>;
export type SetRoastExecutionRequest = z.infer<
  typeof SetRoastExecutionRequestSchema
>;
export type DescriptiveSensoryResult = z.infer<typeof DescriptiveSensoryResultSchema>;
export type SensoryPreferenceAssessment = z.infer<
  typeof SensoryPreferenceAssessmentSchema
>;
export type RecordColourRequest = z.infer<typeof RecordColourRequestSchema>;
export type SaveTasteRequest = z.infer<typeof SaveTasteRequestSchema>;
export type ConcludeExperimentRequest = z.infer<
  typeof ConcludeExperimentRequestSchema
>;
export type AttachRequest = z.infer<typeof AttachRequestSchema>;
export type CreateExperimentRequest = z.infer<typeof CreateExperimentRequestSchema>;
export type AttestRoastSourceRequest = z.infer<
  typeof AttestRoastSourceRequestSchema
>;
export type AttestRoastSourceResponse = z.infer<
  typeof AttestRoastSourceResponseSchema
>;
export type RoastSourceAttestation = z.infer<typeof RoastSourceAttestationSchema>;
export type CreateWorkItemRequest = z.infer<typeof CreateWorkItemRequestSchema>;
export type RoastComparison = z.infer<typeof RoastComparisonSchema>;
export type CreateComparisonRequest = z.infer<typeof CreateComparisonRequestSchema>;
export type EvaluationMethod = z.infer<typeof EvaluationMethodSchema>;
export type ComparisonBlinding = z.infer<typeof ComparisonBlindingSchema>;
export type ComparisonResult = z.infer<typeof ComparisonResultSchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;
export type RecordCuppingRequest = z.infer<typeof RecordCuppingRequestSchema>;
export type RoastApproval = z.infer<typeof RoastApprovalSchema>;
export type CuppingOutcome = z.infer<typeof CuppingOutcomeSchema>;
export type Health = z.infer<typeof HealthSchema>;

/* -- Roasters: controls, batch sizes and default run sheets ---------------- */

const Offset = z.number().int().nonnegative();
const Probe = z.string().trim().min(1);
export const SheetTimeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("CLOCK"), seconds: Offset }),
  z.object({ kind: z.literal("FC"), seconds: Offset }),
  z.object({ kind: z.literal("CHARGE") }).strict(),
  z.object({ kind: z.literal("BT"), probe: Probe, c: z.number().positive() }).strict(),
  z.object({ kind: z.literal("WINDOW"), probe: Probe, low: z.number().positive(), high: z.number().positive(), action: z.string().trim().min(1) }).strict(),
  z.object({ kind: z.literal("EVENT"), event: z.enum(["TURN", "DRY_END", "FIRST_CRACK"]), offset: Offset }).strict(),
  z.object({ kind: z.literal("MANUAL"), cue: z.string().trim().min(1) }).strict(),
]);
export type SheetTrigger = z.infer<typeof SheetTimeSchema>;

export const SheetMilestoneSchema = z.enum(["DRY_END", "FIRST_CRACK", "DROP"]);
export type SheetMilestone = z.infer<typeof SheetMilestoneSchema>;

export const RunSheetRowSchema = z.object({
  id: z.string().min(1),
  time: SheetTimeSchema,
  targetC: z.number().positive().optional(),
  targetSeconds: Offset.optional(),
  stage: z.string(),
  watchFor: z.string(),
  /** Keyed by control id. Null holds the previous setting. */
  settings: z.record(z.string(), z.number().nullable()),
  /** Marked by hand; null is marked as no milestone. Absent on older sheets, which go by the stage name. */
  milestone: SheetMilestoneSchema.nullable().optional(),
});

export type RunSheetRow = z.infer<typeof RunSheetRowSchema>;

export const RoasterControlSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  unit: z.string().trim(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  step: z.number().positive(),
  allowed: z.array(z.number()).min(1).optional(),
});
export type RoasterControl = z.infer<typeof RoasterControlSchema>;

/** A batch or roasted weight: positive, to the hundredth of a gram (833.33). */
export const GramsSchema = z
  .number()
  .positive()
  .refine((grams) => Math.abs(Math.round(grams * 100) - grams * 100) < 1e-6, { message: "Use at most two decimals." });

/** A roaster's batch size: whole grams (833). */
export const BatchGramsSchema = z.number().int("Use whole grams.").positive();

export const RoasterSizeSchema = z.object({
  slotId: z.string().min(1).optional(),
  /** Goes up each time the table or charge BT is saved. */
  revision: z.number().int().nonnegative().optional(),
  grams: BatchGramsSchema,
  chargeC: z.number().nullable(),
  /** Null until a default run sheet is saved for this size. */
  rows: z.array(RunSheetRowSchema).nullable(),
});
export type RoasterSize = z.infer<typeof RoasterSizeSchema>;

const Configuration = {
  configRevision: z.number().int().nonnegative().optional(),
  btProbe: Probe.nullable().optional(),
  verified: z.boolean().optional(),
};
export const RoasterSchema = z.object({
  ...Configuration,
  id: z.string(),
  name: z.string(),
  /** Taken off the list; still named by its roasts and plans. */
  retired: z.boolean().optional(),
  /** When a roast was last recorded on it; picks the roaster to open on. */
  lastUsedAt: z.string().nullable(),
  /** The batch size Record roast starts on, for every coffee. */
  defaultSlotId: z.string().nullable().optional(),
  controls: z.array(RoasterControlSchema),
  /** Largest first. */
  sizes: z.array(RoasterSizeSchema),
});
export type Roaster = z.infer<typeof RoasterSchema>;

export const CreateRoasterRequestSchema = z.object({ name: z.string().trim().min(1) });

/** Deleted outright, or only hidden because roasts, plans or configuration name it. */
export const RemoveRoasterResponseSchema = z.object({ roasterId: z.string(), deleted: z.boolean() });

/** The whole list, in order. A control without an id is new. */
export const SaveControlsRequestSchema = z.object({
  ...Configuration,
  controls: z.array(RoasterControlSchema.extend({ id: z.string().min(1).nullable() }))
    .refine((controls) => controls.every((c) => c.min === null || c.max === null || c.min <= c.max), {
      message: "A control's min must not be above its max.",
    }),
});
export type SaveControlsRequest = z.infer<typeof SaveControlsRequestSchema>;

export const SaveSizeRequestSchema = z.object({
  /** The table revision this edit started from. Absent for a new size. */
  revision: z.number().int().nonnegative().optional(),
  chargeC: z.number().nullable(),
  rows: z.array(RunSheetRowSchema).nullable(),
});
export type SaveSizeRequest = z.infer<typeof SaveSizeRequestSchema>;

export const SetDefaultSizeRequestSchema = z.object({ slotId: z.string().min(1).nullable() });

/* -- Green lots, as the poster screens edit them --------------------------- */

const optionalText = z.string().trim().transform((value) => (value === "" ? null : value)).nullable();

export const LotFieldsSchema = z.object({
  name: z.string().trim().min(1),
  origin: optionalText,
  region: optionalText,
  variety: optionalText,
  altitudeMinM: z.number().int().positive().nullable(),
  altitudeMaxM: z.number().int().positive().nullable(),
  supplier: optionalText,
  cropYear: optionalText,
  /** yyyy-mm-dd */
  receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  process: optionalText,
  /** Null when green weight is not tracked. */
  receivedGrams: z.number().int().nonnegative().nullable(),
  densityGramsPerLitre: z.number().positive().nullable(),
  moisturePct: z.number().positive().nullable(),
});
export type LotFields = z.infer<typeof LotFieldsSchema>;

export const SaveLotRequestSchema = LotFieldsSchema.refine(
  (lot) => lot.altitudeMinM === null || lot.altitudeMaxM === null || lot.altitudeMinM <= lot.altitudeMaxM,
  { message: "The lowest altitude must not be above the highest." },
);

export const LotSchema = LotFieldsSchema.extend({
  id: z.string(),
  /** Received weight minus every charge roasted from the lot. Null when untracked. */
  stockGrams: z.number().nullable(),
});
export type Lot = z.infer<typeof LotSchema>;

export const LotListSchema = z.object({
  /** Newest first. */
  lots: z.array(LotSchema),
  processes: z.array(z.string()),
});

/* -- Plans, roast records, lot profiles and SCA-104 cupping ---------------- */

export const AsRoastedRowSchema = RunSheetRowSchema.extend({ why: z.string() });
export type AsRoastedRow = z.infer<typeof AsRoastedRowSchema>;

/** ROAST: an earlier roast of the same lot, as it was roasted. */
export const SheetSourceKindSchema = z.enum(["PLAN", "PROFILE", "ROAST", "DEFAULT", "BLANK"]);
export type SheetSourceKind = z.infer<typeof SheetSourceKindSchema>;

const Revision = z.number().int().nonnegative();
const RequestId = z.string().min(1).max(128);

const ObjectiveSchema = z.object({ key: z.string().min(1), label: z.string().trim().min(1) });
/** A planning view. The last digit of each whole °C selects a checkpoint. */
export const CheckpointGridSchema = z.object({
  pattern: z.enum(["0358", "05", "5-058"]),
  startC: z.number().int().min(1).max(999),
  endC: z.number().int().min(1).max(999),
}).strict().refine(grid => grid.startC <= grid.endC, "Choose a rising checkpoint range.");
export type CheckpointGrid = z.infer<typeof CheckpointGridSchema>;

export const SheetContextSchema = z.object({
  checkpoints: CheckpointGridSchema.optional(),
  version: z.literal(2),
  slotId: z.string().min(1).nullable(),
  nominalGrams: GramsSchema.nullable().optional(),
  objective: ObjectiveSchema.nullable(),
  notes: z.string(),
  maxDropC: z.number().positive().nullable(),
  experimental: z.boolean(),
  configRevision: z.number().int().nonnegative(),
  /** The roaster table's revision, when the roast was recorded straight from it. */
  tableRevision: z.number().int().nonnegative().optional(),
  machine: z.object({
    name: z.string(), btProbe: Probe.nullable(), verified: z.boolean(), controls: z.array(RoasterControlSchema),
  }).optional(),
});
export type SheetContext = z.infer<typeof SheetContextSchema>;

/** A time range in seconds, such as 4:25–4:35 for drying. */
export const TargetRangeSchema = z.object({ low: z.number().int().nonnegative(), high: z.number().int().nonnegative() })
  .refine((r) => r.low <= r.high, { message: "Start of the range must come first." });
export type TargetRange = z.infer<typeof TargetRangeSchema>;

/** What a plan aims for. A missing moment has no target. The drop target is the sheet's drop limit. */
export const PlanTargetsSchema = z.object({
  drying: TargetRangeSchema.optional(),
  maillard: TargetRangeSchema.optional(),
  firstCrack: TargetRangeSchema.optional(),
  development: TargetRangeSchema.optional(),
});
export type PlanTargets = z.infer<typeof PlanTargetsSchema>;

/**
 * The rising BT where the plan expects dry end (colour change) and the start
 * of first crack, like Artisan's phase limits. They divide the run sheet into
 * drying, Maillard and development. A missing one is not set.
 */
export const PlanMilestonesSchema = z.object({
  dryEndC: z.number().int().min(1).max(299).optional(),
  firstCrackC: z.number().int().min(1).max(299).optional(),
}).refine((m) => m.dryEndC === undefined || m.firstCrackC === undefined || m.dryEndC < m.firstCrackC,
  { message: "Dry end comes before first crack.", path: ["firstCrackC"] });
export type PlanMilestones = z.infer<typeof PlanMilestonesSchema>;

const PlanFieldsObjectSchema = z.object({
  targets: PlanTargetsSchema.optional(),
  milestones: PlanMilestonesSchema.optional(),
  sheet: SheetContextSchema.optional(),
  revision: Revision.optional(),
  lotId: z.string().min(1),
  roasterId: z.string().min(1),
  grams: GramsSchema,
  /** yyyy-mm-dd */
  plannedFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  sourceKind: SheetSourceKindSchema.exclude(["PLAN"]),
  /** The roast a profile was saved from, or the roast itself, when the plan starts from one. */
  sourceRoastId: z.string().nullable(),
  /** The sheet as it was when the plan started from it; changes are measured against it. */
  sourceRows: z.array(RunSheetRowSchema),
  chargeC: z.number().nullable(),
  rows: z.array(RunSheetRowSchema),
});
export const PlanFieldsSchema = PlanFieldsObjectSchema.refine((plan) => plan.sourceKind !== "ROAST" || plan.sourceRoastId !== null, {
  message: "A plan that starts from a roast names it.", path: ["sourceRoastId"],
});
export type PlanFields = z.infer<typeof PlanFieldsSchema>;

export const PlanSchema = PlanFieldsObjectSchema.extend({
  id: z.string(),
  /** GENERATED: copied from a roaster's table when a roast was recorded from it. */
  origin: z.enum(["USER", "GENERATED"]).optional(),
  /** A plan copied from a saved profile carries its name. */
  name: z.string().nullable().optional(),
  /** Set once the roast is recorded; the plan is locked from then on. */
  roastId: z.string().nullable(),
  updatedAt: z.string(),
});
export type Plan = z.infer<typeof PlanSchema>;

export const ColourSchema = z.object({ bean: z.number().nullable(), ground: z.number().nullable() });

export const Sca104AttributesSchema = z.object({
  fragrance: z.number().int().min(1).max(9),
  aroma: z.number().int().min(1).max(9),
  flavour: z.number().int().min(1).max(9),
  aftertaste: z.number().int().min(1).max(9),
  acidity: z.number().int().min(1).max(9),
  sweetness: z.number().int().min(1).max(9),
  mouthfeel: z.number().int().min(1).max(9),
  overall: z.number().int().min(1).max(9),
});

/** Roast level, a personal reference beside the SCA forms. */
export const ROAST_LEVELS = ["ULTRA_LIGHT", "LIGHT", "MEDIUM", "MEDIUM_DARK", "DARK", "TOO_DARK"] as const;
/** The first scale judged against the aim; 0017_roast_level_scale.sql moved saved cuppings to the closest level. */
const OLD_LEVELS: Record<string, (typeof ROAST_LEVELS)[number]> = {
  TOO_LIGHT: "ULTRA_LIGHT", SLIGHTLY_LIGHT: "LIGHT", RIGHT: "MEDIUM", SLIGHTLY_DARK: "MEDIUM_DARK",
};
export const RoastVerdictSchema = z.preprocess(
  (value) => (typeof value === "string" ? OLD_LEVELS[value] ?? value : value),
  z.enum(ROAST_LEVELS),
);
export type RoastVerdict = (typeof ROAST_LEVELS)[number];

/** A word you tasted, and where it sits on the flavour wheel when it is on it. */
export const TastingNoteSchema = z.object({
  word: z.string().trim().min(1),
  family: z.string().nullable(),
  group: z.string().nullable(),
});
export type TastingNote = z.infer<typeof TastingNoteSchema>;

const Intensity = z.number().int().min(0).max(15).nullable();
/** Added after the first cuppings were saved: those read as not rated. */
const LaterIntensity = Intensity.default(null);

export const CuppingFormSchema = z.object({
  /** yyyy-mm-dd */
  cuppedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cups: z.union([z.literal(1), z.literal(5)]),
  attributes: Sca104AttributesSchema,
  nonUniform: z.number().int().min(0).max(5),
  defective: z.number().int().min(0).max(5),
  /** SCA-103 6.2: every section's total intensity, 0 to 15. */
  fragranceIntensity: LaterIntensity,
  aromaIntensity: LaterIntensity,
  flavourIntensity: LaterIntensity,
  aftertasteIntensity: LaterIntensity,
  mouthfeelIntensity: LaterIntensity,
  /** SCA-103 6.3.1 and 6.3.2: up to five for fragrance and aroma, five for flavor and aftertaste. */
  aroma: z.array(TastingNoteSchema).max(5),
  flavour: z.array(TastingNoteSchema).max(5),
  acidity: Intensity,
  acidityWords: z.string(),
  sweetness: Intensity,
  sweetnessWords: z.string(),
  mainTastes: z.array(z.enum(["SWEET", "SOUR", "SALTY", "BITTER", "UMAMI"])).max(2),
  mouthfeel: z.array(z.enum(["ROUGH", "OILY", "SMOOTH", "MOUTH_DRYING", "METALLIC"])).max(2),
  verdict: RoastVerdictSchema.nullable(),
  overallImpression: z.string(),
});
export type CuppingForm = z.infer<typeof CuppingFormSchema>;

/** Agtron is often read at the cupping table, so the cupping can carry it; left out, the roast's colour stays as it is. */
export const SaveCuppingRequestSchema = CuppingFormSchema.extend({ nextRoast: z.string(), colour: ColourSchema.optional() });
export type SaveCuppingRequest = z.infer<typeof SaveCuppingRequestSchema>;

/** In-progress cupping on a table: partial SCA-104 attributes and notes synced across switches and devices. */
const DraftScore = z.number().int().min(1).max(9).nullable();
export const CuppingDraftAttributesSchema = z.object({
  fragrance: DraftScore,
  aroma: DraftScore,
  flavour: DraftScore,
  aftertaste: DraftScore,
  acidity: DraftScore,
  sweetness: DraftScore,
  mouthfeel: DraftScore,
  overall: DraftScore,
});
export const CuppingDraftSchema = CuppingFormSchema.extend({
  attributes: CuppingDraftAttributesSchema,
  nextRoast: z.string(),
  agtron: z.object({ bean: z.string(), ground: z.string() }).optional(),
  again: z.boolean().optional(),
  updatedAt: z.string().optional(),
});
export type CuppingDraft = z.infer<typeof CuppingDraftSchema>;

export const CuppingDraftSummarySchema = z.object({
  scoredCount: z.number().int().min(0).max(8),
  updatedAt: z.string().nullable(),
});
export type CuppingDraftSummary = z.infer<typeof CuppingDraftSummarySchema>;

export const CuppingSchema = CuppingFormSchema.extend({
  form: z.literal("SCA_104"),
  score: z.number(),
  raw: z.number(),
  sum: z.number().int(),
  restDays: z.number().int().nullable(),
});
export type Cupping = z.infer<typeof CuppingSchema>;

export const FieldStateSchema = z.enum(["CONFIRMED", "ESTIMATED", "COPIED", "UNKNOWN"]);
export const ExecutionModeSchema = z.enum(["FOLLOWED", "CHANGED", "PARTIAL", "UNKNOWN"]);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

// Observations can be sparse. A measured BT has no implied clock position.
export const ObservationSchema = z.object({
  crossing: z.enum(["RISING", "FALLING"]).optional(),
  stepId: z.string().min(1).nullable(),
  controlId: z.string().min(1).nullable(),
  value: z.number().nullable(),
  btC: z.number().nullable(),
  seconds: z.number().int().nonnegative().nullable(),
  state: z.enum(["CONFIRMED", "ESTIMATED"]),
  source: z.string().optional(),
}).refine(o => o.value !== null || o.btC !== null || o.seconds !== null, "Enter an observation or remove the empty row.")
  .refine(o => o.value === null || o.controlId !== null, "Choose the observed control.");
export type Observation = z.infer<typeof ObservationSchema>;
export const ExecutionReviewSchema = z.object({
  // Operator-entered only. Legacy timestamps may be entry times.
  session: z.object({
    id: z.string().trim().max(120).optional(),
    position: z.number().int().positive().optional(),
    previous: z.string().trim().max(120).optional(),
    gapSeconds: z.number().int().nonnegative().optional(),
    previousDropC: z.number().positive().optional(),
    soak: z.string().trim().max(500).optional(),
  }).nullable().optional(),
  mode: ExecutionModeSchema,
  states: z.record(z.string(), FieldStateSchema),
  observations: z.array(ObservationSchema),
  method: z.enum(["MANUAL", "PROGRAM"]).optional(),
  program: z.string().optional(),
  completeManualSheet: z.boolean().optional(),
  sourceRefs: z.record(z.string(), z.string()).optional(),
});
export type ExecutionReview = z.infer<typeof ExecutionReviewSchema>;
export const ExecutionEvidenceSchema = ExecutionReviewSchema.extend({
  version: z.literal(1),
  planRevision: Revision.nullable(),
  plannedChargeC: z.number().nullable(),
  reviewedAt: z.string().nullable(),
  weightReview: z.boolean(),
  dryEndCleared: z.boolean(),
});

const AdditionalMeasurements = {
  turningPointSeconds: z.number().int().nonnegative().nullable().optional(),
  turningPointTempC: z.number().positive().nullable().optional(),
  dryEndTempC: z.number().positive().nullable().optional(),
  firstCrackTempC: z.number().positive().nullable().optional(),
};

export const RoastRecordFieldsSchema = z.object({
  ...AdditionalMeasurements,
  review: ExecutionReviewSchema.optional(),
  confirmWeightDifference: z.boolean().optional(),
  revision: Revision.optional(),
  requestId: RequestId.optional(),
  roastedGrams: GramsSchema.nullable(),
  /** No roasted weight was taken, said on purpose. Cleared by entering a weight. */
  weightNotTaken: z.boolean().optional(),
  skipCupping: z.boolean().optional(),
  dropTempC: z.number().nullable(),
  dryEndSeconds: z.number().int().nonnegative().nullable(),
  firstCrackSeconds: z.number().int().nonnegative().nullable(),
  dropSeconds: z.number().int().nonnegative().nullable(),
  chargeGrams: GramsSchema.nullable(),
  chargeC: z.number().nullable(),
  colour: ColourSchema,
  sourceKind: SheetSourceKindSchema,
  sourceRows: z.array(RunSheetRowSchema),
  rows: z.array(AsRoastedRowSchema),
  notes: z.string(),
});
export type RoastRecordFields = z.infer<typeof RoastRecordFieldsSchema>;

/** What was followed, said when the roast is recorded. UNSURE leaves it for the end of the day. */
export const FollowedSchema = z.enum(["TABLE", "CHANGED", "UNSURE"]);
export type Followed = z.infer<typeof FollowedSchema>;

/** Quick record, during the session: the rest is entered afterwards. */
export const CreateRoastRecordRequestSchema = z.object({
  /** Record from the roaster's table for this batch size, instead of a plan. */
  table: z.object({ slotId: z.string().min(1), tableRevision: Revision, configRevision: Revision }).optional(),
  /** Record from the coffee's saved profile, by the roast it was saved from. */
  profile: z.object({ roastId: z.string().min(1) }).optional(),
  followed: FollowedSchema.optional(),
  skipCupping: z.boolean().optional(),
  /** The table as roasted, when followed is CHANGED. */
  rows: z.array(AsRoastedRowSchema).optional(),
  roastedGrams: GramsSchema.nullable().optional(),
  slotId: z.string().min(1).nullable().optional(),
  objective: ObjectiveSchema.nullable().optional(),
  requestId: RequestId.optional(),
  planRevision: Revision.optional(),
  confirmWeightDifference: z.boolean().optional(),
  lotId: z.string().min(1),
  roasterId: z.string().min(1),
  /** The lot's open plan, which the save locks. */
  planId: z.string().nullable(),
  chargeGrams: GramsSchema,
  /** yyyy-mm-dd, the roaster's own day */
  roastDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** When the roast was taken off the screen: the first photo's time, or the moment of saving. */
  roastedAt: z.iso.datetime({ offset: true }),
});
export type CreateRoastRecordRequest = z.infer<typeof CreateRoastRecordRequestSchema>;

/** `finish` takes a draft off the pending list; saving without it keeps the draft open. */
export const SaveRoastRecordRequestSchema = RoastRecordFieldsSchema.extend({ finish: z.boolean() });
export type SaveRoastRecordRequest = z.infer<typeof SaveRoastRecordRequestSchema>;

export const SaveCuppingQueueRequestSchema = z.object({
  skipCupping: z.boolean(),
  revision: Revision,
});

export const SaveRoastedWeightRequestSchema = z.object({
  requestId: RequestId.optional(), revision: Revision.optional(), roastedGrams: GramsSchema.nullable(),
  /** With no weight: none was taken. */
  notTaken: z.boolean().optional(),
}).refine(r => !(r.notTaken && r.roastedGrams !== null), "Enter a weight or mark it as not taken, not both.");

/** Links a finished roast with no plan to the steps it ran, as followed, for its batch size. */
export const LinkStepsRequestSchema = z.object({
  requestId: RequestId.optional(), revision: Revision, slotId: z.string().min(1),
  plannedChargeC: z.number().finite().nullable(),
});
export type LinkStepsRequest = z.infer<typeof LinkStepsRequestSchema>;

export const RoastSummarySchema = z.object({
  realCompleted: z.boolean().optional(),
  sheet: SheetContextSchema.optional(),
  intendedGrams: GramsSchema.nullable().optional(),
  ...AdditionalMeasurements,
  revision: Revision.optional(),
  evidence: ExecutionEvidenceSchema.nullable().optional(),
  dryEndConflict: z.boolean().optional(),
  measuredWeightLossPct: z.number().nullable().optional(),
  id: z.string(),
  /** R-004 */
  number: z.string(),
  roastDate: z.string(),
  /** ISO time the roast came off the roaster; older roasts carry the time they were entered. */
  roastedAt: z.string(),
  /** Quick-recorded and still pending its roasted weight or details. */
  draft: z.boolean(),
  lotId: z.string(),
  lotTitle: z.string(),
  roasterId: z.string().nullable(),
  roasterName: z.string().nullable(),
  chargeGrams: z.number().nullable(),
  chargeC: z.number().nullable(),
  roastedGrams: z.number().nullable(),
  weightNotTaken: z.boolean().optional(),
  dropTempC: z.number().nullable(),
  dryEndSeconds: z.number().nullable(),
  firstCrackSeconds: z.number().nullable(),
  dropSeconds: z.number().nullable(),
  colour: ColourSchema,
  /** SCA score, from either cupping form. */
  score: z.number().nullable(),
  cuppedOn: z.string().nullable(),
  skipCupping: z.boolean().optional(),
  cuppingDraftSummary: CuppingDraftSummarySchema.nullable().optional(),
  /** Aroma then flavour notes from the cupping, each word once. Empty until cupped. */
  tastingNotes: z.array(TastingNoteSchema),
  verdict: RoastVerdictSchema.nullable(),
  /** The cupping's overall impression, null until cupped or when left blank. */
  impression: z.string().nullable().optional(),
  notes: z.string(),
  nextRoast: z.string().nullable(),
  photoId: z.string().nullable(),
  curveCsvId: z.string().optional(),
  savedAsProfile: z.boolean(),
  /** The name it is saved under as a profile. */
  profileName: z.string().nullable().optional(),
  /** The profile it was recorded from. */
  planName: z.string().nullable().optional(),
  /** The targets of the plan the roast was recorded from; null when it had none. */
  planTargets: PlanTargetsSchema.nullable().optional(),
  /** Where its plan expected dry end and first crack; the roast's own dry end and first crack BTs are what happened. */
  planMilestones: PlanMilestonesSchema.nullable().optional(),
});
export type RoastSummary = z.infer<typeof RoastSummarySchema>;

export const RoastRecordSchema = RoastSummarySchema.extend({
  planId: z.string().nullable(),
  sourceKind: SheetSourceKindSchema.nullable(),
  sourceRows: z.array(RunSheetRowSchema),
  rows: z.array(AsRoastedRowSchema),
  /** Null for roasts not cupped, or cupped on the old form. */
  cupping: CuppingSchema.nullable(),
  /** In-progress cupping draft synced to the server, cleared on final save. */
  cuppingDraft: CuppingDraftSchema.nullable().optional(),
  /** Cuppings of this roast on earlier days, newest first; a same-day correction replaces instead. */
  earlierCuppings: z.array(z.object({ cuppedOn: z.string(), score: z.number(), restDays: z.number().nullable() })).default([]),
});
export type RoastRecord = z.infer<typeof RoastRecordSchema>;

export const SaveProfileNameRequestSchema = z.object({ name: z.string().trim().max(40) });

export const SaveProfileRequestSchema = z.object({ name: z.string().trim().min(1, "Name the profile.").max(40) });

export const LotProfileSchema = z.object({
  name: z.string(),
  lotId: z.string(),
  roasterId: z.string(),
  grams: GramsSchema,
  roastId: z.string(),
  roastNumber: z.string(),
  chargeC: z.number().nullable(),
  rows: z.array(RunSheetRowSchema),
  firstCrackSeconds: z.number().nullable(),
  dropSeconds: z.number().nullable(),
});
export type LotProfile = z.infer<typeof LotProfileSchema>;

export const PlanListSchema = z.object({ plans: z.array(PlanSchema) });
export const RoastSummaryListSchema = z.object({ roasts: z.array(RoastSummarySchema) });
export const LotProfileListSchema = z.object({ profiles: z.array(LotProfileSchema) });
export const SaveNextRoastRequestSchema = z.object({ nextRoast: z.string() });
