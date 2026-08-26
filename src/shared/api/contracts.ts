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

/**
 * The complete mutable profile read by the planning UI.
 *
 * The summary endpoint is enough to draw batch-size choices. Once one is
 * selected, every numeric leaf comes from this contract; the client must never
 * regenerate authored starting profiles and thereby hide calibration writes.
 */
export const MachineBatchProfileSchema = MachineBatchProfileSummarySchema.extend({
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

export const ResolvePlanActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("BUILD_ON_ROAST"), roastId: z.string().min(1) }),
  z.object({ kind: z.literal("START_FRESH_FROM_PROFILE") }),
]);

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
  z.object({ kind: z.literal("SEVERAL_APPROVED_CHOOSE_ONE") }),
  z.object({ kind: z.literal("SAME_LOT_NOTHING_SUITABLE") }),
  z.object({ kind: z.literal("GREEN_RULE_ONLY"), chosenByUser: z.boolean() }),
  z.object({ kind: z.literal("GREEN_RULE_WITH_HISTORY"), chosenByUser: z.boolean() }),
  z.object({ kind: z.literal("NO_HEURISTIC_CONFIGURED") }),
]);

const DecisionRecordSchema = z.object({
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
  }).nullable(),
  resolvedPlan: ResolvedPlanSchema.nullable(),
  planningUnavailableBecause: z.string().nullable(),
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
export type ResolvePlanRequest = z.infer<typeof ResolvePlanRequestSchema>;
export type ResolvePlanAction = z.infer<typeof ResolvePlanActionSchema>;
export type ResolvePlanResponse = z.infer<typeof ResolvePlanResponseSchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;
