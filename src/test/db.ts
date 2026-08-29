import {
  buildSeed,
  PROCESS_VOCABULARY,
  type GreenLotRecord,
  type RoastRecord,
  type RoasterRecord,
  type SeedData,
} from "./seed";
import { slugify } from "../shared/lib/slug";
import {
  M10_CONFIG,
  M2_CONFIG,
  PROBAT_P12_CONFIG,
  type Machine,
} from "../entities/roast/machine";
import {
  authoredStartingProfiles,
  type MachineBatchProfile,
} from "../entities/roast/batch-profile";
import type { RoastStatusValue } from "../entities/roast/status";
import {
  formatRange,
  type TargetRange,
} from "../entities/measurement";
import { resolvePlan } from "../features/roasts/lib/roast-plan";
import { advisorCard } from "../features/roasts/lib/advisor";
import {
  deltaBtC,
  dryDeltaSeconds,
  DRY_TOLERANCE_SECONDS,
} from "../features/roasts/lib/comparison-strip";
import type { RoastExecutionValue } from "../entities/roast/execution";
import {
  BASE_SCORE,
  CUP_ATTRIBUTES,
  type CupValues,
} from "../features/cupping/lib/sca-score";
import type {
  AcceptedChange,
} from "../features/roasts/lib/first-roast-selection";
import type {
  HistoricalPlanSnapshot,
} from "../features/roasts/lib/resolve-plan-operation";
import type { RoastCorrection } from "../entities/roast/control-sequence";
import {
  technicalAssessmentFromExecution,
  type TechnicalRoastAssessment,
} from "../entities/roast/technical-assessment";
import {
  withTechnicalAssessment,
  type RoastOutcomeSnapshot,
} from "../entities/roast/sensory-outcome";
import type {
  AcceptedRoastPlanSnapshot,
  CorrectRoastEventRequest,
  CreateGreenLotRequest,
  CreateRoastRequest,
  CreateRoastResponse,
  GreenLot,
  GreenLotDetailResponse,
  GreenLotListResponse,
  GreenLotSort,
  PatchGreenLotRequest,
  PatchRoastRequest,
  RecordCuppingRequest,
  RoastContext,
  RoastDetailRest,
  RoastListResponse,
  RoastListRow,
  RecordRoastEventRequest,
  RoastEvent,
} from "../shared/api/contracts";
import { deriveRoastMetrics } from "../entities/roast/derived-metrics";
import { attachmentView } from "../entities/roast/attachment-view";
import { descriptiveFromCupping } from "../features/cupping/lib/cupping-record";
import {
  createEmpiricalService,
  type EmpiricalRepository,
} from "../../api/empirical/service";
import type {
  DeferredWorkItem,
  PersistedRoastEmpiricalOutcome,
  RoastAttachment,
  RoastColourMeasurement,
  RoastExperiment,
  RoastSourceAttestation,
} from "../entities/roast/empirical-outcome";
import type { RoastComparison } from "../entities/roast/roast-comparison";
import type { ArtifactStore, StoredArtifact } from "../../api/empirical/artifact-store";
import {
  createRoastEventService,
  legacyTimingFromEvents,
  migrateLegacyRoastTiming,
  type RoastEventAggregate,
  type RoastEventRepository,
} from "../entities/roast/roast-event";

/**
 * The mock API's brain.
 *
 * MSW handlers stay thin wrappers over these functions so the same logic backs
 * both component tests and `pnpm dev` against the mock. It is a stand-in for a
 * real API — not a substitute for one, and not security for anything deployed
 * (§3, §11).
 *
 * The one rule this file exists to honour: **derived fields are computed here,
 * on read.** Nothing derived is ever stored, so correcting a charge weight can
 * never leave a stale DTR behind (§6).
 */

let data: SeedData = buildSeed();
let sequence = data.roasts.length;

/**
 * Batch profiles, held as MUTABLE STATE rather than regenerated per read.
 *
 * `authoredStartingProfiles` returns fresh objects each call, so a calibration
 * written against one would vanish on the next request — the write would look
 * as if it had worked. Only the M10 has authored profiles; the M2 and P12 have
 * none, which is a different fact from having none configured yet.
 */
let profiles: MachineBatchProfile[] = authoredStartingProfiles(M10_CONFIG);

export interface RoastPlanningHistoryState {
  roastId: string;
  planSnapshot: HistoricalPlanSnapshot;
  corrections: readonly RoastCorrection[] | null;
  acceptedChange: AcceptedChange | null;
  /** Present for product-created REST plans; legacy fixtures have only the old view. */
  acceptedSnapshot?: AcceptedRoastPlanSnapshot;
}

let planningHistory: RoastPlanningHistoryState[] = [];

let roastEvents: RoastEvent[] = [];
let eventSequence = 0;

export function resetDb(): void {
  data = buildSeed();
  sequence = data.roasts.length;
  profiles = authoredStartingProfiles(M10_CONFIG);
  planningHistory = [];
  roastEvents = [];
  eventSequence = 0;
  empiricalRoasts = [];
  workItems = [];
  experiments = [];
  colours = [];
  attachments = [];
  attestations = [];
  comparisons = [];
  artifactBytes.clear();
  empiricalSequence = 0;
  migrateAllLegacyTiming();
  seedEmpirical();
}

/**
 * Captured roast milestones.
 *
 * `atSeconds` IS DERIVED HERE, on write, from the roast's own CHARGE — the same
 * rule §6 applies to weight loss and DTR. A client that computed its own offset
 * would be a second opinion about what zero was, and two tabs would disagree.
 *
 * Ordering is by `occurredAt`, not by insertion: an event entered afterwards
 * belongs where it happened, not at the end of the list.
 */
const mockRoastEventRepository: RoastEventRepository = {
  load: (roastId): RoastEventAggregate | null => {
    const roast = data.roasts.find((candidate) => candidate.id === roastId);
    return roast
      ? {
          roastId,
          status: roast.status,
          events: structuredClone(
            roastEvents.filter((event) => event.roastId === roastId),
          ),
        }
      : null;
  },
  save: (aggregate) => {
    const roast = data.roasts.find(
      (candidate) => candidate.id === aggregate.roastId,
    );
    if (!roast) throw new Error(`No roast ${aggregate.roastId}`);
    roast.status = aggregate.status;
    roastEvents = [
      ...roastEvents.filter((event) => event.roastId !== aggregate.roastId),
      ...structuredClone(aggregate.events),
    ];
  },
  nextEventId: () => `event-${++eventSequence}`,
};

const roastEventService = createRoastEventService(mockRoastEventRepository);

/** Test/mock adapter. Production policy lives in entities/roast/roast-event. */
export const roastEventStore = {
  forRoast: roastEventService.list,
  byId: (roastId: string, eventId: string): RoastEvent | null =>
    roastEventService.list(roastId).find((event) => event.id === eventId) ?? null,
  record: (roastId: string, input: RecordRoastEventRequest): RoastEvent =>
    roastEventService.record(roastId, input),
  correct: (
    roastId: string,
    eventId: string,
    input: CorrectRoastEventRequest,
  ): RoastEvent => roastEventService.correct(roastId, eventId, input),
  retract: (roastId: string, eventId: string): void =>
    roastEventService.retract(roastId, eventId),
};

function migrateAllLegacyTiming(): void {
  const recordedAt = new Date().toISOString();
  for (const roast of data.roasts)
    migrateLegacyRoastTiming(
      mockRoastEventRepository,
      roast.id,
      {
        firstCrackSeconds: roast.firstCrackSeconds,
        dropSeconds: roast.dropSeconds,
      },
      recordedAt,
    );
}

// Local development starts from the same migrated representation as tests.
migrateAllLegacyTiming();

/* -- Empirical outcomes, deferred work and artifacts ----------------------- */

let empiricalRoasts: PersistedRoastEmpiricalOutcome[] = [];
let workItems: DeferredWorkItem[] = [];
let experiments: RoastExperiment[] = [];
let colours: RoastColourMeasurement[] = [];
let attachments: RoastAttachment[] = [];
let attestations: RoastSourceAttestation[] = [];
let comparisons: RoastComparison[] = [];
let empiricalSequence = 0;

/**
 * In-memory adapter for the empirical service.
 *
 * Mirrors `api/empirical/sqlite-repository` exactly in behaviour and holds NO
 * policy of its own — which work item a colour completes, whether an experiment
 * may be concluded twice, and what a source classification permits all live in
 * the service and the entities beneath it.
 */
const mockEmpiricalRepository: EmpiricalRepository = {
  ensureRoast: (roastId, source) => {
    if (empiricalRoasts.some((roast) => roast.roastId === roastId)) return;
    empiricalRoasts = [
      ...empiricalRoasts,
      {
        roastId,
        sourceClassification: source,
        execution: null,
        corrections: [],
        technical: null,
        descriptive: null,
        preference: null,
      },
    ];
  },
  attestSource: (attestation, item) => {
    empiricalRoasts = empiricalRoasts.map((roast) =>
      roast.roastId === attestation.roastId
        ? { ...roast, sourceClassification: attestation.newClassification }
        : roast,
    );
    attestations = [...attestations, structuredClone(attestation)];
    if (item) completeMockWorkItem(item);
  },
  attestationsForRoast: (roastId) =>
    structuredClone(
      attestations.filter((attestation) => attestation.roastId === roastId),
    ),
  roast: (roastId) => {
    const found = empiricalRoasts.find((roast) => roast.roastId === roastId);
    return found ? structuredClone(found) : null;
  },
  saveRoast: (outcome) => {
    empiricalRoasts = [
      ...empiricalRoasts.filter((roast) => roast.roastId !== outcome.roastId),
      structuredClone(outcome),
    ];
  },

  insertWorkItem: (item) => {
    workItems = [...workItems, structuredClone(item)];
  },
  workItem: (id) => {
    const found = workItems.find((item) => item.id === id);
    return found ? structuredClone(found) : null;
  },
  workItems: () => structuredClone(workItems),
  workItemsForRoast: (roastId) =>
    structuredClone(workItems.filter((item) => item.roastId === roastId)),

  insertExperiment: (experiment, conclusionTask) => {
    experiments = [...experiments, structuredClone(experiment)];
    if (conclusionTask) workItems = [...workItems, structuredClone(conclusionTask)];
  },
  experiment: (id) => {
    const found = experiments.find((item) => item.id === id);
    return found ? structuredClone(found) : null;
  },
  experimentForRoast: (roastId) => {
    const found = experiments.find(
      (experiment) => experiment.roastId === roastId,
    );
    return found ? structuredClone(found) : null;
  },
  concludeExperiment: (experiment, item) => {
    experiments = experiments.map((candidate) =>
      candidate.id === experiment.id ? structuredClone(experiment) : candidate,
    );
    if (item) completeMockWorkItem(item);
  },

  insertColourAndCompleteWorkItem: (colour, item) => {
    colours = [...colours, structuredClone(colour)];
    workItems = workItems.map((candidate) =>
      candidate.id === item.id ? structuredClone(item) : candidate,
    );
  },
  coloursForRoast: (roastId) =>
    structuredClone(colours.filter((colour) => colour.roastId === roastId)),

  saveOutcomeAndCompleteWorkItem: (outcome, item) => {
    empiricalRoasts = [
      ...empiricalRoasts.filter((roast) => roast.roastId !== outcome.roastId),
      structuredClone(outcome),
    ];
    workItems = workItems.map((candidate) =>
      candidate.id === item.id ? structuredClone(item) : candidate,
    );
  },

  insertComparison: (comparison, item) => {
    comparisons = [...comparisons, structuredClone(comparison)];
    if (item) completeMockWorkItem(item);
  },
  comparison: (id) => {
    const found = comparisons.find((comparison) => comparison.id === id);
    return found ? structuredClone(found) : null;
  },
  comparisonsForRoast: (roastId) =>
    structuredClone(
      comparisons.filter(
        (comparison) =>
          comparison.roastAId === roastId || comparison.roastBId === roastId,
      ),
    ),

  insertAttachment: (attachment, item) => {
    attachments = [...attachments, structuredClone(attachment)];
    if (item) completeMockWorkItem(item);
  },
  attachment: (id) => {
    const found = attachments.find((attachment) => attachment.id === id);
    return found ? structuredClone(found) : null;
  },
  attachmentsForRoast: (roastId) =>
    structuredClone(
      attachments.filter((attachment) => attachment.roastId === roastId),
    ),
};

const completeMockWorkItem = (item: DeferredWorkItem): void => {
  workItems = workItems.map((candidate) =>
    candidate.id === item.id ? structuredClone(item) : candidate,
  );
};

/**
 * Artifact bytes for the mock API, held in memory.
 *
 * Content-addressed exactly like the filesystem store it stands in for, so the
 * same upload/rollback protocol runs in both — the only difference is where
 * the bytes end up. It is not durable and does not pretend to be: `pnpm dev`
 * against the mock loses uploads on reload, the same deal as every other row
 * in this file.
 */
const artifactBytes = new Map<string, Uint8Array>();

const mockHash = (bytes: Uint8Array): string => {
  // FNV-1a over the bytes, widened to 64 hex characters so the key has the
  // same SHAPE as a real SHA-256 one. Browser code cannot call node:crypto and
  // must not block on the async WebCrypto digest here.
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const seed = `${hash.toString(16).padStart(8, "0")}${bytes.byteLength.toString(16).padStart(8, "0")}`;
  return seed.repeat(4).slice(0, 64);
};

export const mockArtifactStore: ArtifactStore = {
  put: (bytes) => {
    const contentHash = mockHash(bytes);
    const storageKey = `${contentHash.slice(0, 2)}/${contentHash.slice(2, 4)}/${contentHash}`;
    const created = !artifactBytes.has(storageKey);
    if (created) artifactBytes.set(storageKey, new Uint8Array(bytes));
    return Promise.resolve({
      storageKey,
      contentHash,
      byteSize: bytes.byteLength,
      created,
      rollbackDeletionSafe: true,
    } satisfies StoredArtifact);
  },
  read: (storageKey) => {
    const found = artifactBytes.get(storageKey);
    if (!found) return Promise.reject(new Error(`No stored artifact ${storageKey}.`));
    return Promise.resolve(new Uint8Array(found));
  },
  remove: (storageKey) => {
    artifactBytes.delete(storageKey);
    return Promise.resolve();
  },
};

const empiricalService = createEmpiricalService(mockEmpiricalRepository, {
  id: (prefix) => `${prefix}-${++empiricalSequence}`,
});

export const empiricalStore = {
  service: empiricalService,
  repository: mockEmpiricalRepository,
  workItems: () => structuredClone(workItems),
  experimentFor: (roastId: string): RoastExperiment | null => {
    const found = experiments.find(
      (experiment) => experiment.roastId === roastId,
    );
    return found ? structuredClone(found) : null;
  },
  experiment: (id: string) => mockEmpiricalRepository.experiment(id),
  attachment: (id: string) => mockEmpiricalRepository.attachment(id),
  attestationsFor: (roastId: string) =>
    mockEmpiricalRepository.attestationsForRoast(roastId),
  comparisonsFor: (roastId: string) =>
    mockEmpiricalRepository.comparisonsForRoast(roastId),
  reviewFor: (roastId: string) => ({
    outcome: mockEmpiricalRepository.roast(roastId),
    colours: mockEmpiricalRepository.coloursForRoast(roastId),
    attachments: mockEmpiricalRepository
      .attachmentsForRoast(roastId)
      .map(attachmentView),
    experiment: mockEmpiricalRepository.experimentForRoast(roastId),
    workItems: mockEmpiricalRepository.workItemsForRoast(roastId),
    comparisons: mockEmpiricalRepository.comparisonsForRoast(roastId),
  }),
};

/**
 * The demo dataset's empirical starting point.
 *
 * Every seeded roast is a DEMO_FIXTURE, and saying so is the point: the log has
 * to be able to show at a glance that these are not real evidence. Two deferred
 * tasks exist so the worklist has both a future and an actionable item to draw
 * without the client inventing either.
 */
function seedEmpirical(): void {
  for (const roast of data.roasts) {
    mockEmpiricalRepository.ensureRoast(roast.id, "DEMO_FIXTURE");
    empiricalService.setExecution(roast.id, roast.execution);
  }

  const recent = data.roasts.at(-1);
  if (!recent) return;

  // Actionable now — its date has passed.
  empiricalService.createWorkItem({
    kind: "ATTACH_CURVE_SCREENSHOT",
    roastId: recent.id,
    actionableAt: null,
    note: "Attach the curve screenshot for this roast.",
  });

  // NOT actionable yet. The date comes from the seed, never from a rest
  // duration the client made up.
  const tasteAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
  empiricalService.createWorkItem({
    kind: "TASTE_ROAST",
    roastId: recent.id,
    actionableAt: tasteAt,
    note: "Taste this roast once it has rested.",
  });
}

/**
 * Seed the empirical store as the module loads, not only on reset.
 *
 * `resetDb()` runs in every test's `beforeEach`, so wiring the seed there alone
 * looked correct and was green everywhere — while the DEV SERVER, which never
 * calls it, served an empty store. Two symptoms fell out of that: every
 * `/review` answered 404 ("Could not load this roast's record"), and the list's
 * source badge fell back to UNVERIFIED_HISTORICAL for records that are in fact
 * demo fixtures.
 *
 * Runs after the repository, service and store above are initialised — a
 * function declaration hoists, but the consts it closes over do not.
 */
seedEmpirical();

export const profileStore = {
  all: () => profiles,
  byId: (id: string) => profiles.find((p) => p.id === id) ?? null,
  forMachineNamed: (name: string) => profiles.filter((p) => p.machineId === name),
  replace: (next: MachineBatchProfile) => {
    profiles = profiles.map((p) => (p.id === next.id ? next : p));
    return next;
  },
};

/**
 * Immutable decision/resolution snapshots for the new planning path.
 *
 * Legacy seed plans predate this record and deliberately do not get upgraded
 * by resolving them against today's profile. Tests and future save transport
 * insert the by-value response that was actually shown when the plan was made.
 */
export const planningHistoryStore = {
  byRoastId: (roastId: string) =>
    planningHistory.find((entry) => entry.roastId === roastId) ?? null,
  replace: (next: RoastPlanningHistoryState) => {
    const saved = structuredClone(next);
    planningHistory = [
      ...planningHistory.filter((entry) => entry.roastId !== next.roastId),
      saved,
    ];
    return saved;
  },
};

/** Optional outcome-learning state; reads and writes clone immutable values. */
export const roastOutcomeStore = {
  byRoastId: (roastId: string): RoastOutcomeSnapshot<TechnicalRoastAssessment> | null => {
    const record = data.roasts.find((roast) => roast.id === roastId);
    return record?.outcomeLearning ? structuredClone(record.outcomeLearning) : null;
  },
  replace: (
    roastId: string,
    next: RoastOutcomeSnapshot<TechnicalRoastAssessment>,
  ): RoastOutcomeSnapshot<TechnicalRoastAssessment> => {
    const record = data.roasts.find((roast) => roast.id === roastId);
    if (!record) throw new Error(`No roast ${roastId}`);
    record.outcomeLearning = structuredClone(next);
    return structuredClone(record.outcomeLearning);
  },
};

export const db = {
  get roasts() {
    return data.roasts;
  },
  get greenLots() {
    return data.greenLots;
  },
  get roasters() {
    return data.roasters;
  },
};

/* -- Derivation (§6) -------------------------------------------------------- */

function derived(roast: RoastRecord) {
  const green = roast.greenInGrams;
  const out = roast.roastedOutGrams;
  const { firstCrackSeconds: fc, dropSeconds: drop } = legacyTimingFor(roast);

  const weightLossPct =
    green != null && out != null && green > 0 && out > 0 && out <= green
      ? ((green - out) / green) * 100
      : null;

  const developmentSeconds =
    fc != null && drop != null && drop - fc > 0 ? drop - fc : null;

  const totalSeconds = drop != null && drop > 0 ? drop : null;

  const dtrPct =
    developmentSeconds != null && totalSeconds != null
      ? (developmentSeconds / totalSeconds) * 100
      : null;

  return {
    weightLossPct,
    developmentSeconds,
    totalSeconds,
    dtrPct,
    // Plain bead-temperature difference, not a per-minute rate.
    deltaBtC: deltaBtC(roast.firstCrackTempC, roast.dropTempC) ?? null,
  };
}

/**
 * Compatibility boundary only. Historical scalars are migrated at startup;
 * every remaining GraphQL read projects from canonical event storage.
 */
export function legacyTimingFor(roast: RoastRecord): {
  firstCrackSeconds: number | null;
  dropSeconds: number | null;
} {
  const projected = legacyTimingFromEvents(
    roastEvents.filter((event) => event.roastId === roast.id),
  );
  return projected;
}

const cuppingTotal = (values: CupValues): number =>
  BASE_SCORE + CUP_ATTRIBUTES.reduce((sum, key) => sum + values[key], 0);

/** A TargetRange, with the joined display form the schema promises. */
const shapeRange = (range: TargetRange) => ({
  __typename: "TargetRange" as const,
  low: range.low,
  high: range.high,
  display: formatRange(range),
});

/**
 * The plan as the schema exposes it. `firstCrackProjected` is derived here on
 * read (drying + Maillard) and never stored — same rule as weight loss and DTR.
 */
/**
 * The batch profile a roast ran on, or null when it was never recorded.
 *
 * Never inferred from greenInGrams. A legacy roast simply has no profile, and
 * therefore no targets — which is the honest answer.
 */
function profileForRoast(record: RoastRecord): MachineBatchProfile | null {
  if (record.machineBatchProfileId == null) return null;
  return profileStore.byId(record.machineBatchProfileId);
}

function shapePlan(record: RoastRecord) {
  if (!record.plan) return null;
  const resolved = resolvePlan(record.plan, profileForRoast(record));
  if (!resolved) return null;
  const referenceId = record.plan.referenceRoastId;
  const reference = referenceId
    ? data.roasts.find((r) => r.id === referenceId)
    : undefined;
  return {
    __typename: "RoastPlan" as const,
    chargeBias: resolved.chargeBias,
    cupGoal: resolved.cupGoal,
    chargeTempC: shapeRange(resolved.chargeTempC),
    drying: shapeRange(resolved.drying),
    maillard: shapeRange(resolved.maillard),
    firstCrackProjected: shapeRange(resolved.firstCrackProjected),
    development: shapeRange(resolved.development),
    deltaBtC: shapeRange(resolved.deltaBtC),
    referenceRoast: reference ? shapeReferenceRoast(reference) : null,
  };
}

/** The advisor card, or null when no cupping has recorded an outcome yet. */
function shapeAdvisor(record: RoastRecord) {
  const card = advisorCard({
    primaryOutcome: record.cupping?.primaryOutcome,
    stalled: record.execution === "STALLED",
    state: record.advisorState ?? "PENDING",
  });
  if (!card) return null;
  return {
    __typename: "Advisor" as const,
    ruleId: card.ruleId,
    header: card.header,
    text: card.text,
    tag: card.tag,
    state: card.state,
  };
}

/* -- Shaping into GraphQL objects ------------------------------------------ */

const lotById = (id: string): GreenLotRecord | undefined =>
  data.greenLots.find((lot) => lot.id === id);

const roasterById = (id: string | null): RoasterRecord | undefined =>
  id === null ? undefined : data.roasters.find((r) => r.id === id);

export function shapeRoaster(record: RoasterRecord) {
  const roasts = data.roasts.filter((r) => r.roasterId === record.id);
  const lastUsedAt = roasts
    .map((r) => r.roastDate)
    .sort()
    .at(-1);

  const config = record.configKey ? MACHINE_CONFIGS[record.configKey] : undefined;

  return {
    __typename: "Roaster" as const,
    id: record.id,
    name: record.name,
    manufacturer: config?.manufacturer ?? null,
    model: config?.model ?? null,
    nominalCapacityMinG: config?.nominalCapacityMinG ?? null,
    nominalCapacityMaxG: config?.nominalCapacityMaxG ?? null,
    controlChannels: (config?.controlChannels ?? []).map((c) => ({
      __typename: "MachineControlChannel" as const,
      ...c,
      unitLabel: null,
    })),
    sensors: (config?.sensors ?? []).map((sensor) => ({
      __typename: "MachineSensor" as const,
      ...sensor,
      unitLabel: null,
    })),
    heatingTraits: (config?.heatingTraits ?? []).map((t) => ({
      __typename: "MachineTrait" as const,
      type: t.type,
      label: t.label ?? null,
    })),
    // Null for a machine nobody has configured a rule for. It still logs
    // roasts; it just generates no first-roast plans.
    firstRoastHeuristicId: config?.firstRoastHeuristicId ?? null,
    type: record.type,
    active: record.active,
    roastCount: roasts.length,
    lastUsedAt: lastUsedAt ? `${lastUsedAt}T09:00:00.000Z` : null,
  };
}

const MACHINE_CONFIGS: Record<string, Machine | undefined> = {
  [M10_CONFIG.name]: M10_CONFIG,
  [M2_CONFIG.name]: M2_CONFIG,
  [PROBAT_P12_CONFIG.name]: PROBAT_P12_CONFIG,
};

export function shapeGreenLot(record: GreenLotRecord) {
  const roasts = data.roasts.filter((r) => r.greenLotId === record.id);
  const scored = roasts.filter(
    (r): r is RoastRecord & { cupping: NonNullable<RoastRecord["cupping"]> } =>
      r.cupping !== null,
  );
  const totals = scored.map((r) => cuppingTotal(r.cupping));

  let bestScore: number | null = null;
  let bestBatch: string | null = null;
  scored.forEach((roast, index) => {
    const total = totals[index];
    if (total !== undefined && (bestScore === null || total > bestScore)) {
      bestScore = total;
      bestBatch = roast.batch;
    }
  });

  const average =
    totals.length > 0
      ? totals.reduce((a, n) => a + n, 0) / totals.length
      : null;

  // Half the range — the ± figure in the lots table. Meaningless with one
  // score, so it stays null until there are two.
  const spread =
    totals.length > 1 ? (Math.max(...totals) - Math.min(...totals)) / 2 : null;

  const lastRoastedAt =
    roasts
      .map((r) => r.roastDate)
      .sort()
      .at(-1) ?? null;

  return {
    __typename: "GreenLot" as const,
    id: record.id,
    name: record.name,
    slug: record.slug,
    origin: record.origin,
    producer: record.producer,
    variety: record.variety,
    altitude: record.altitude,
    arrivalDate: record.arrivalDate,
    process: record.process,
    processSlug: record.processSlug,
    remainingGrams: record.remainingGrams,
    densityGramsPerLitre: record.densityGramsPerLitre,
    moisturePct: record.moisturePct,
    stats: {
      __typename: "GreenLotStats" as const,
      roastCount: roasts.length,
      scoredCount: scored.length,
      averageScore: average,
      bestScore,
      bestBatch,
      spread,
      lastRoastedAt,
    },
  };
}

/**
 * Everything about a roast that does not point at another roast.
 *
 * Split out so `shapePlan` can resolve a reference without the two functions
 * calling each other: shapeRoast → shapePlan → shapeReferenceRoast → core is a
 * chain, not a cycle. TypeScript cannot infer a return type through mutual
 * recursion, and the alternative — annotating both by hand — means two large
 * shapes to keep in step.
 */
function shapeRoastCore(record: RoastRecord) {
  const lot = lotById(record.greenLotId);
  const roaster = roasterById(record.roasterId);
  if (!lot) throw new Error(`Roast ${record.id} references a missing lot`);

  const cupping = record.cupping;
  const timing = legacyTimingFor(record);

  return {
    __typename: "Roast" as const,
    id: record.id,
    batch: record.batch,
    roastDate: record.roastDate,
    status: record.status,
    greenLot: shapeGreenLot(lot),
    roaster: roaster ? shapeRoaster(roaster) : null,
    greenInGrams: record.greenInGrams,
    roastedOutGrams: record.roastedOutGrams,
    chargeTempC: record.chargeTempC,
    turningPointSeconds: record.turningPointSeconds,
    turningPointTempC: record.turningPointTempC,
    machineBatchProfileId: record.machineBatchProfileId,
    dryEndSeconds: record.dryEndSeconds,
    dryEndTempC: record.dryEndTempC,
    firstCrackSeconds: timing.firstCrackSeconds,
    firstCrackTempC: record.firstCrackTempC,
    dropSeconds: timing.dropSeconds,
    dropTempC: record.dropTempC,
    ...derived(record),
    curvePhotoUrl: record.curvePhotoUrl,
    notes: record.notes,
    tastingNotes: record.tastingNotes,
    cupping: cupping
      ? {
          __typename: "CuppingScore" as const,
          fragranceAroma: cupping.fragranceAroma,
          flavour: cupping.flavour,
          aftertaste: cupping.aftertaste,
          acidity: cupping.acidity,
          body: cupping.body,
          balance: cupping.balance,
          overall: cupping.overall,
          judgedTotal: cuppingTotal(cupping) - BASE_SCORE,
          baseScore: BASE_SCORE,
          total: cuppingTotal(cupping),
          cuppedAt: cupping.cuppedAt,
          primaryOutcome: cupping.primaryOutcome,
          secondaryOutcome: cupping.secondaryOutcome,
          versusPrevious: cupping.versusPrevious,
        }
      : null,
    // Legacy seed values are migrated into empirical state during reset. The
    // old record field is now read-only compatibility input, never a writer.
    execution: mockEmpiricalRepository.roast(record.id)?.execution ?? record.execution,
    cuppingVerdict: record.cuppingVerdict,
    isReference: record.isReference,
  };
}

/**
 * A reference roast as seen from inside a plan: the roast, with its own plan
 * and advisor cut off. One level is what "copied from batch 10" needs, and a
 * real resolver would impose the same depth limit rather than let a query walk
 * the reference chain forever.
 */
function shapeReferenceRoast(record: RoastRecord) {
  return { ...shapeRoastCore(record), plan: null, advisor: null };
}

export function shapeRoast(record: RoastRecord) {
  return {
    ...shapeRoastCore(record),
    plan: shapePlan(record),
    advisor: shapeAdvisor(record),
  };
}

/* -- Filtering and sorting -------------------------------------------------- */

export interface RoastFilterArgs {
  query?: string | null;
  status?: RoastStatusValue[] | null;
  lotSlugs?: string[] | null;
  processSlugs?: string[] | null;
  roasterIds?: string[] | null;
  origins?: string[] | null;
  batchSizeGrams?: number[] | null;
  roastedFrom?: string | null;
  roastedTo?: string | null;
}

export interface RoastSortArgs {
  field: "ROAST_DATE" | "BEAN" | "DTR" | "WEIGHT_LOSS" | "SCORE";
  direction: "ASC" | "DESC";
}

const has = (values: unknown[] | null | undefined): boolean =>
  Array.isArray(values) && values.length > 0;

function matches(roast: RoastRecord, filter: RoastFilterArgs): boolean {
  const lot = lotById(roast.greenLotId);
  const roaster = roasterById(roast.roasterId);

  if (has(filter.status) && !filter.status?.includes(roast.status)) return false;
  if (has(filter.lotSlugs) && !filter.lotSlugs?.includes(lot?.slug ?? ""))
    return false;
  if (
    has(filter.processSlugs) &&
    !filter.processSlugs?.includes(lot?.processSlug ?? "")
  )
    return false;
  if (has(filter.roasterIds) && !filter.roasterIds?.includes(roaster?.id ?? ""))
    return false;
  if (has(filter.origins) && !filter.origins?.includes(slugify(lot?.origin ?? "")))
    return false;
  if (
    has(filter.batchSizeGrams) &&
    !filter.batchSizeGrams?.includes(roast.greenInGrams ?? -1)
  )
    return false;
  if (filter.roastedFrom && roast.roastDate < filter.roastedFrom) return false;
  if (filter.roastedTo && roast.roastDate > filter.roastedTo) return false;

  if (filter.query) {
    const needle = filter.query.toLowerCase();
    const haystack = [
      roast.batch,
      lot?.name,
      lot?.origin,
      lot?.process,
      roaster?.name,
      ...roast.tastingNotes,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(needle)) return false;
  }

  return true;
}

function sortKey(roast: RoastRecord, field: RoastSortArgs["field"]): number | string {
  switch (field) {
    case "BEAN":
      return lotById(roast.greenLotId)?.name ?? "";
    case "DTR":
      return derived(roast).dtrPct ?? -1;
    case "WEIGHT_LOSS":
      return derived(roast).weightLossPct ?? -1;
    case "SCORE":
      return roast.cupping ? cuppingTotal(roast.cupping) : -1;
    case "ROAST_DATE":
      return roast.roastDate;
  }
}

function compareRoasts(sort: RoastSortArgs) {
  return (a: RoastRecord, b: RoastRecord): number => {
    const left = sortKey(a, sort.field);
    const right = sortKey(b, sort.field);
    let result =
      typeof left === "string" && typeof right === "string"
        ? left.localeCompare(right)
        : Number(left) - Number(right);
    // Batch number is the tiebreak everywhere, so equal keys stay in a stable,
    // meaningful order rather than whatever the source array happened to hold.
    if (result === 0) result = a.batch.localeCompare(b.batch);
    return sort.direction === "DESC" ? -result : result;
  };
}

/* -- Queries ---------------------------------------------------------------- */

export function queryRoasts(args: {
  filter?: RoastFilterArgs | null;
  sort?: RoastSortArgs | null;
  first?: number | null;
  after?: string | null;
}) {
  const filter = args.filter ?? {};
  const matching = data.roasts.filter((roast) => matches(roast, filter));

  // Absent sort params mean the tab's default — newest first — applied here in
  // the query layer, never written into the URL (§4).
  const sorted = [...matching].sort(
    compareRoasts(args.sort ?? { field: "ROAST_DATE", direction: "DESC" }),
  );

  const first = args.first ?? 25;
  const startIndex = args.after
    ? sorted.findIndex((r) => r.id === args.after) + 1
    : 0;
  const page = sorted.slice(startIndex, startIndex + first);
  const endIndex = startIndex + page.length;

  return {
    __typename: "RoastConnection" as const,
    edges: page.map((roast) => ({
      __typename: "RoastEdge" as const,
      cursor: roast.id,
      node: shapeRoast(roast),
    })),
    pageInfo: {
      __typename: "PageInfo" as const,
      hasNextPage: endIndex < sorted.length,
      endCursor: page.at(-1)?.id ?? null,
    },
    totalCount: sorted.length,
    unfilteredCount: data.roasts.length,
  };
}

export function queryRoast(id: string) {
  const record = data.roasts.find((r) => r.id === id);
  return record ? shapeRoast(record) : null;
}

export type GreenLotSortField =
  | "NAME"
  | "ORIGIN"
  | "PROCESS"
  | "ROAST_COUNT"
  | "SCORED_COUNT"
  | "SPREAD"
  | "AVERAGE_SCORE";

export function queryGreenLots(
  sort?: { field: GreenLotSortField; direction: "ASC" | "DESC" } | null,
) {
  const shaped = data.greenLots.map(shapeGreenLot);
  if (!sort) {
    // Default: most recently roasted first, matching the lots tab.
    return shaped.sort((a, b) =>
      (b.stats.lastRoastedAt ?? "").localeCompare(a.stats.lastRoastedAt ?? ""),
    );
  }

  const key = (lot: (typeof shaped)[number]): string | number => {
    switch (sort.field) {
      case "NAME":
        return lot.name;
      case "ORIGIN":
        return lot.origin ?? "";
      case "PROCESS":
        return lot.process ?? "";
      case "ROAST_COUNT":
        return lot.stats.roastCount;
      case "SCORED_COUNT":
        return lot.stats.scoredCount;
      case "SPREAD":
        return lot.stats.spread ?? -1;
      case "AVERAGE_SCORE":
        return lot.stats.averageScore ?? -1;
    }
  };

  return shaped.sort((a, b) => {
    const left = key(a);
    const right = key(b);
    const result =
      typeof left === "string" && typeof right === "string"
        ? left.localeCompare(right)
        : Number(left) - Number(right);
    return sort.direction === "DESC" ? -result : result;
  });
}

export const queryRoasters = () => data.roasters.map(shapeRoaster);

export function queryRoaster(id: string) {
  const record = data.roasters.find((r) => r.id === id);
  return record ? shapeRoaster(record) : null;
}

/** What the worklist tab shows, and why. The server decides — the UI renders. */
export function queryWorkItems() {
  const items = [];
  for (const roast of data.roasts) {
    const item = workItemFor(roast);
    if (item) items.push(item);
  }
  return items;
}

/**
 * The attention band under the Today board.
 *
 * Both panels are the server's judgement, not the client's: a filtered roast
 * list has no way to count how often a lot has missed its drying target, which
 * is exactly the §6/§7 reason these arrive pre-decided.
 */
export function queryAttention() {
  const cupReferenceRoasts = data.roasts
    .filter((r) => r.isReference && r.cuppingVerdict === "NOT_YET_CUPPED")
    .map((r) => shapeRoast(r));

  const recheckTolerance = [];
  for (const lot of data.greenLots) {
    // Every miss counts, not just a repeated one: the design flags a lot the
    // first time its drying leaves the window, because one bad batch is
    // exactly when re-checking the filing is cheapest.
    const misses = data.roasts
      .filter((r) => r.greenLotId === lot.id)
      .map((r) =>
        dryDeltaSeconds(r.dryEndSeconds, resolvePlan(r.plan, profileForRoast(r))),
      )
      .filter(
        (d): d is number => d !== null && Math.abs(d) > DRY_TOLERANCE_SECONDS,
      );

    if (misses.length === 0) continue;

    const worst = misses.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));

    recheckTolerance.push({
      __typename: "ToleranceRecheck" as const,
      greenLot: shapeGreenLot(lot),
      missedCount: misses.length,
      worstDryDeltaSeconds: worst,
    });
  }
  // Alphabetical by lot name, as the design sorts it.
  recheckTolerance.sort((a, b) =>
    a.greenLot.name.localeCompare(b.greenLot.name, undefined, {
      sensitivity: "base",
    }),
  );

  return {
    __typename: "Attention" as const,
    cupReferenceRoasts,
    recheckTolerance,
  };
}

/* -- Compatibility test helper for empirical execution -------------------- */

const roastById = (id: string): RoastRecord => {
  const record = data.roasts.find((r) => r.id === id);
  if (!record) throw new Error(`No roast ${id}`);
  return record;
};

export function setRoastExecution(input: {
  roastId: string;
  execution: RoastExecutionValue;
}) {
  const record = roastById(input.roastId);
  empiricalService.setExecution(input.roastId, input.execution);
  record.outcomeLearning = withTechnicalAssessment(
    record.outcomeLearning ?? { technical: null, descriptive: null, preference: null },
    technicalAssessmentFromExecution(
      input.execution,
      legacyTimingFor(record).dropSeconds == null ? null : true,
      new Date().toISOString(),
    ),
  );
  return { __typename: "RoastPayload" as const, roast: shapeRoast(record) };
}

function workItemFor(roast: RoastRecord) {
  const shaped = () => shapeRoast(roast);
  switch (roast.status) {
    case "DRAFT":
      return {
        __typename: "WorkItem" as const,
        id: `work-${roast.id}`,
        kind: "ADD_DETAILS" as const,
        roast: shaped(),
        note: "Logged from the machine · curve numbers still missing",
      };
    case "RESTING":
      return {
        __typename: "WorkItem" as const,
        id: `work-${roast.id}`,
        kind: "WAIT" as const,
        roast: shaped(),
        note: "Degassing · nothing to do yet",
      };
    case "READY":
      return {
        __typename: "WorkItem" as const,
        id: `work-${roast.id}`,
        kind: "CUP_NOW" as const,
        roast: shaped(),
        note: "Rested · put it on the table",
      };
    case "CUPPED":
    case "ABORTED":
      return null;
  }
}

export function queryRoastFilterFacets() {
  const count = <T>(items: T[], key: (item: T) => string | null) => {
    const tally = new Map<string, number>();
    for (const item of items) {
      const value = key(item);
      if (value === null) continue;
      tally.set(value, (tally.get(value) ?? 0) + 1);
    }
    return tally;
  };

  const facet = (
    tally: Map<string, number>,
    label: (value: string) => string,
  ) =>
    [...tally.entries()]
      .map(([value, n]) => ({
        __typename: "FacetValue" as const,
        value,
        label: label(value),
        count: n,
      }))
      // Alphabetical everywhere — the design's decision, and it keeps the
      // popover stable as counts move around.
      .sort((a, b) => a.label.localeCompare(b.label));

  const lotName = (slug: string) =>
    data.greenLots.find((l) => l.slug === slug)?.name ?? slug;
  const roasterName = (id: string) =>
    data.roasters.find((r) => r.id === id)?.name ?? id;
  const originName = (slug: string) =>
    data.greenLots.find((l) => slugify(l.origin ?? "") === slug)?.origin ?? slug;
  const processName = (slug: string) =>
    data.greenLots.find((l) => l.processSlug === slug)?.process ?? slug;

  return {
    __typename: "RoastFilterFacets" as const,
    lots: facet(
      count(data.roasts, (r) => lotById(r.greenLotId)?.slug ?? null),
      lotName,
    ),
    processes: facet(
      count(data.roasts, (r) => lotById(r.greenLotId)?.processSlug ?? null),
      processName,
    ),
    roasters: facet(
      count(data.roasts, (r) => r.roasterId),
      roasterName,
    ),
    origins: facet(
      count(data.roasts, (r) => {
        const origin = lotById(r.greenLotId)?.origin;
        return origin ? slugify(origin) : null;
      }),
      originName,
    ),
    batchSizes: facet(
      count(data.roasts, (r) =>
        r.greenInGrams === null ? null : String(r.greenInGrams),
      ),
      (value) => `${value} g`,
    ),
    statuses: facet(
      count(data.roasts, (r) => r.status),
      (value) => value.charAt(0) + value.slice(1).toLowerCase(),
    ),
  };
}



/* -- Mutations -------------------------------------------------------------- */

const nextBatch = (): string => String(++sequence).padStart(2, "0");
const today = (): string => new Date().toISOString().slice(0, 10);

export function logRoast(input: {
  greenLotId?: string | null;
  newLotName?: string | null;
  roasterId?: string | null;
  /** The profile the roaster chose. Never derived from greenInGrams. */
  machineBatchProfileId?: string | null;
  roastDate: string;
  greenInGrams?: number | null;
  curvePhotoUrl?: string | null;
}) {
  let lot = input.greenLotId ? lotById(input.greenLotId) : undefined;

  if (!lot && input.newLotName) {
    // Logging against an unknown bean mints the lot too — hence greenLot in the
    // payload may be brand new.
    const name = input.newLotName.trim();
    lot = data.greenLots.find(
      (l) => l.name.toLowerCase() === name.toLowerCase(),
    );
    if (!lot) {
      lot = {
        id: `lot-${slugify(name)}`,
        name,
        slug: slugify(name),
        origin: null,
        producer: null,
        variety: null,
        altitude: null,
        arrivalDate: null,
        process: null,
        processSlug: null,
        remainingGrams: 0,
        densityGramsPerLitre: null,
        moisturePct: null,
        // Nothing measured yet, so the tolerance is a guess and says so.
      };
      data.greenLots.push(lot);
    }
  }

  if (!lot) throw new Error("logRoast needs either greenLotId or newLotName");

  const record: RoastRecord = {
    id: `roast-${crypto.randomUUID().slice(0, 8)}`,
    batch: nextBatch(),
    roastDate: input.roastDate,
    status: "DRAFT",
    greenLotId: lot.id,
    roasterId: input.roasterId ?? null,
    // Whatever the roaster chose, or null. NEVER inferred from greenInGrams.
    machineBatchProfileId: input.machineBatchProfileId ?? null,
    greenInGrams: input.greenInGrams ?? null,
    roastedOutGrams: null,
    chargeTempC: null,
    turningPointSeconds: null,
    turningPointTempC: null,
    dryEndSeconds: null,
    dryEndTempC: null,
    firstCrackSeconds: null,
    firstCrackTempC: null,
    dropSeconds: null,
    dropTempC: null,
    curvePhotoUrl: input.curvePhotoUrl ?? null,
    notes: null,
    tastingNotes: [],
    cupping: null,
    // Planning is optional and Skip is a first-class action, so a freshly
    // logged roast legitimately has no plan.
    plan: null,
    execution: "CLEAN",
    cuppingVerdict: "NOT_YET_CUPPED",
    isReference: false,
    advisorState: null,
    outcomeLearning: null,
  };

  data.roasts.unshift(record);

  // The server, not the client, decides what the lot has left.
  lot.remainingGrams = Math.max(0, lot.remainingGrams - (record.greenInGrams ?? 0));

  const roaster = roasterById(record.roasterId);

  return {
    __typename: "LogRoastPayload" as const,
    roast: shapeRoast(record),
    greenLot: shapeGreenLot(lot),
    roaster: roaster ? shapeRoaster(roaster) : null,
    removedWorkItemId: null,
    createdWorkItem: workItemFor(record),
  };
}

export function updateRoast(input: Record<string, unknown> & { id: string }) {
  const record = data.roasts.find((r) => r.id === input.id);
  if (!record) throw new Error(`No roast ${input.id}`);

  const previousStatus = record.status;
  const previousGreen = record.greenInGrams ?? 0;
  const timingBefore = legacyTimingFor(record);

  for (const key of ["firstCrackSeconds", "dropSeconds"] as const) {
    if (input[key] === undefined) continue;
    if (input[key] !== timingBefore[key])
      throw new Error(
        `${key} is a legacy projection of RoastEvents and is no longer independently writable.`,
      );
  }

  for (const [key, value] of Object.entries(input)) {
    if (key === "id" || value === undefined) continue;
    if (key === "firstCrackSeconds" || key === "dropSeconds") continue;
    if (key === "greenLotId") {
      record.greenLotId = value as string;
      continue;
    }
    if (key === "roasterId") {
      record.roasterId = (value as string | null) ?? null;
      continue;
    }
    (record as unknown as Record<string, unknown>)[key] = value;
  }

  // A draft becomes a real roast the moment it has a curve.
  if (
    record.status === "DRAFT" &&
    legacyTimingFor(record).firstCrackSeconds != null &&
    legacyTimingFor(record).dropSeconds != null
  ) {
    record.status = "RESTING";
  }

  const lot = lotById(record.greenLotId);
  if (!lot) throw new Error(`Roast ${record.id} references a missing lot`);

  const delta = (record.greenInGrams ?? 0) - previousGreen;
  if (delta !== 0) lot.remainingGrams = Math.max(0, lot.remainingGrams - delta);

  return {
    __typename: "UpdateRoastPayload" as const,
    roast: shapeRoast(record),
    greenLot: shapeGreenLot(lot),
    removedWorkItemId:
      previousStatus === record.status ? null : `work-${record.id}`,
    createdWorkItem: workItemFor(record),
  };
}

export function createRoaster(input: {
  name: string;
  type?: string | null;
  active?: boolean | null;
}) {
  const record: RoasterRecord = {
    id: `roaster-${slugify(input.name) || Date.now()}`,
    name: input.name,
    type: input.type ?? "",
    active: input.active ?? true,
    // Nothing authored describes a machine somebody added, so it has no traits,
    // no channels and no profiles. Saying so beats inventing a configuration.
    configKey: null,
  };
  data.roasters.push(record);
  return {
    __typename: "RoasterPayload" as const,
    roaster: shapeRoaster(record),
  };
}

export function updateRoaster(
  id: string,
  input: { name?: string; type?: string | null; active?: boolean | null },
) {
  const record = data.roasters.find((r) => r.id === id);
  if (!record) throw new Error(`No roaster ${id}`);
  // Renaming leaves `configKey` alone: the machine is still the one the
  // authored configuration and its profiles describe.
  if (input.name !== undefined) record.name = input.name;
  if (input.type !== undefined) record.type = input.type ?? "";
  if (input.active != null) record.active = input.active;
  return {
    __typename: "RoasterPayload" as const,
    roaster: shapeRoaster(record),
  };
}

export function deleteRoaster(id: string) {
  const record = data.roasters.find((r) => r.id === id);
  if (!record) throw new Error(`No roaster ${id}`);
  if (record.configKey !== null) {
    throw new Error(
      "This authored roaster owns durable machine configuration. Retire it instead of deleting it.",
    );
  }
  const inUse = data.roasts.some((r) => r.roasterId === id);
  if (inUse) {
    throw new Error(
      "This roaster is attached to logged roasts. Retire it instead of deleting it.",
    );
  }
  const index = data.roasters.findIndex((r) => r.id === id);
  data.roasters.splice(index, 1);
  return {
    __typename: "DeleteRoasterPayload" as const,
    deletedRoasterId: id,
  };
}

export function nextBatchNumber(): string {
  return String(sequence + 1).padStart(2, "0");
}

/* -- Core roast REST projections and commands ---------------------------- */

const planRangeView = (range: TargetRange) => ({
  low: range.low,
  high: range.high,
  display: formatRange(range),
});

export const restSourceFor = (roastId: string) =>
  mockEmpiricalRepository.roast(roastId)?.sourceClassification ??
  "UNVERIFIED_HISTORICAL";

const restRow = (record: RoastRecord): RoastListRow => {
  const lot = lotById(record.greenLotId);
  if (!lot) throw new Error(`Roast ${record.id} references a missing lot.`);
  const roaster = roasterById(record.roasterId);
  const projected = deriveRoastMetrics({
    events: roastEventStore.forRoast(record.id),
    greenInGrams: record.greenInGrams,
    roastedOutGrams: record.roastedOutGrams,
    firstCrackTempC: record.firstCrackTempC,
    dropTempC: record.dropTempC,
  });
  return {
    id: record.id,
    batch: record.batch,
    roastDate: record.roastDate,
    status: record.status,
    greenLot: {
      id: lot.id,
      name: lot.name,
      slug: lot.slug,
      origin: lot.origin,
      process: lot.process,
      processSlug: lot.processSlug,
    },
    roaster: roaster ? { id: roaster.id, name: roaster.name } : null,
    machineBatchProfileId: record.machineBatchProfileId,
    greenInGrams: record.greenInGrams,
    roastedOutGrams: record.roastedOutGrams,
    turningPointSeconds: record.turningPointSeconds,
    dryEndSeconds: record.dryEndSeconds,
    chargeTempC: record.chargeTempC,
    ...projected,
    sourceClassification: restSourceFor(record.id),
    cupping: record.cupping ? { total: cuppingTotal(record.cupping) } : null,
    cuppingVerdict: record.cuppingVerdict,
    isReference: record.isReference,
  };
};

const restPlanView = (record: RoastRecord): RoastDetailRest["plan"] => {
  if (!record.plan) return null;
  const reference = record.plan.referenceRoastId
    ? data.roasts.find((roast) => roast.id === record.plan?.referenceRoastId)
    : null;
  const referenceLot = reference ? lotById(reference.greenLotId) : null;
  return {
    chargeBias: record.plan.chargeBias,
    cupGoal: record.plan.cupGoal,
    chargeTempC: planRangeView(record.plan.chargeTempC),
    drying: planRangeView(record.plan.drying),
    maillard: planRangeView(record.plan.maillard),
    firstCrackProjected: planRangeView(
      resolvePlan(record.plan, null)?.firstCrackProjected ?? { low: "", high: "" },
    ),
    development: planRangeView(record.plan.development),
    deltaBtC: planRangeView(record.plan.deltaBtC),
    referenceRoast:
      reference && referenceLot
        ? {
            id: reference.id,
            batch: reference.batch,
            greenLot: {
              id: referenceLot.id,
              name: referenceLot.name,
              slug: referenceLot.slug,
              origin: referenceLot.origin,
              process: referenceLot.process,
              processSlug: referenceLot.processSlug,
            },
            timing: deriveRoastMetrics({
              events: roastEventStore.forRoast(reference.id),
              greenInGrams: reference.greenInGrams,
              roastedOutGrams: reference.roastedOutGrams,
              firstCrackTempC: reference.firstCrackTempC,
              dropTempC: reference.dropTempC,
            }).timing,
            turningPointSeconds: reference.turningPointSeconds,
            dryEndSeconds: reference.dryEndSeconds,
            chargeTempC: reference.chargeTempC,
            firstCrackTempC: reference.firstCrackTempC,
            dropTempC: reference.dropTempC,
          }
        : null,
  };
};

export function restRoastDetail(id: string): RoastDetailRest | null {
  const record = data.roasts.find((roast) => roast.id === id);
  if (!record) return null;
  const history = planningHistoryStore.byRoastId(id);
  const shapedCupping = shapeRoast(record).cupping;
  return {
    ...restRow(record),
    turningPointTempC: record.turningPointTempC,
    dryEndTempC: record.dryEndTempC,
    firstCrackTempC: record.firstCrackTempC,
    dropTempC: record.dropTempC,
    plannedGreenInGrams: null,
    execution: mockEmpiricalRepository.roast(id)?.execution ?? null,
    savedPlan: history?.acceptedSnapshot ?? null,
    plan: restPlanView(record),
    curvePhotoUrl: record.curvePhotoUrl,
    notes: record.notes,
    tastingNotes: [...record.tastingNotes],
    cupping: shapedCupping,
    siblings: data.roasts
      .filter((roast) => roast.greenLotId === record.greenLotId && roast.id !== id)
      .map(restRow),
  };
}

export function restRoastList(args: {
  filter?: RoastFilterArgs | null;
  sort?: RoastSortArgs | null;
  first?: number | null;
  after?: string | null;
}): RoastListResponse {
  const result = queryRoasts(args);
  const facets = queryRoastFilterFacets();
  return {
    totalCount: result.totalCount,
    unfilteredCount: result.unfilteredCount,
    pageInfo: {
      hasNextPage: result.pageInfo.hasNextPage,
      endCursor: result.pageInfo.endCursor,
    },
    rows: result.edges.map((edge) => {
      const record = data.roasts.find((roast) => roast.id === edge.node.id)!;
      return restRow(record);
    }),
    facets: {
      lots: facets.lots,
      processes: facets.processes,
      roasters: facets.roasters,
      origins: facets.origins,
      batchSizes: facets.batchSizes,
      statuses: facets.statuses,
    },
  };
}

/* -- Tasting REST projections --------------------------------------------- */

/**
 * The mock's tasting write, mirroring the durable route exactly.
 *
 * Score, outcomes and notes onto the roast; the descriptive record through the
 * same empirical service the deferred tasting task uses; approval and reference
 * ONLY when the operator stated them.
 */
export function restRecordCupping(
  roastId: string,
  input: RecordCuppingRequest,
): RoastDetailRest {
  const record = data.roasts.find((roast) => roast.id === roastId);
  if (!record) throw new Error(`No roast ${roastId}.`);

  record.cupping = {
    ...input.score,
    cuppedAt: new Date().toISOString(),
    primaryOutcome: input.primaryOutcome,
    secondaryOutcome: input.secondaryOutcome ?? null,
    versusPrevious: input.versusPrevious ?? null,
  };
  if (input.notes !== undefined && input.notes !== null) record.notes = input.notes;
  if (input.tastingNotes) record.tastingNotes = [...input.tastingNotes];
  record.status = "CUPPED";

  const outcome = mockEmpiricalRepository.roast(roastId);
  if (outcome) {
    const pending = mockEmpiricalRepository
      .workItemsForRoast(roastId)
      .find((item) => item.kind === "TASTE_ROAST" && item.status === "PENDING");
    empiricalService.saveOutcome(
      roastId,
      {
        axis: "DESCRIPTIVE",
        value: descriptiveFromCupping(input, {
          flavourDescriptors: outcome.descriptive?.flavourDescriptors ?? [],
          notes: outcome.descriptive?.notes ?? record.notes,
        }),
      },
      pending?.id,
    );
    if (input.approval) {
      const current = mockEmpiricalRepository.roast(roastId)!;
      empiricalService.saveOutcome(roastId, {
        axis: "PREFERENCE",
        value: {
          preference: current.preference?.preference ?? null,
          targetFit: current.preference?.targetFit ?? null,
          worksForBlack: current.preference?.worksForBlack ?? null,
          worksForMilk: current.preference?.worksForMilk ?? null,
          approvedForRepeat: input.approval.cuppingVerdict === "APPROVED",
          preferredReference: input.approval.isReference,
          notes: current.preference?.notes ?? null,
        },
      });
    }
  }

  if (input.approval) {
    // A lot has one reference; promoting a roast clears the previous holder.
    if (input.approval.isReference)
      for (const other of data.roasts)
        if (other.greenLotId === record.greenLotId && other.id !== record.id)
          other.isReference = false;
    record.cuppingVerdict = input.approval.cuppingVerdict;
    record.isReference = input.approval.isReference;
  }

  return restRoastDetail(roastId)!;
}

/** Everything already written down, for the sheet's type-to-find box. */
export const restTastingNotes = (): string[] =>
  [...new Set(data.roasts.flatMap((roast) => roast.tastingNotes))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );

/* -- Green lot REST projections ------------------------------------------- */

/**
 * The mock's green lots, in the REST contract's shape.
 *
 * `shapeGreenLot` already derives the stats the lots table shows; this drops
 * the GraphQL typename and nothing else, so the two transports cannot disagree
 * about what a lot is while both still exist.
 */
const restLotFrom = (record: GreenLotRecord): GreenLot => {
  const { __typename, stats, ...lot } = shapeGreenLot(record);
  const { __typename: _statsTypename, ...rest } = stats;
  return { ...lot, stats: rest };
};

const restProcessVocabulary = (): string[] =>
  [
    ...new Set([
      ...PROCESS_VOCABULARY,
      ...data.greenLots.map((lot) => lot.process).filter((p): p is string => !!p),
    ]),
  ].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

export function restLots(sort?: GreenLotSort | null): GreenLotListResponse {
  return {
    lots: queryGreenLots(sort ?? undefined).map((lot) =>
      restLotFrom(data.greenLots.find((record) => record.id === lot.id)!),
    ),
    processVocabulary: restProcessVocabulary(),
  };
}

export function restLot(id: string): GreenLotDetailResponse | null {
  const record = lotById(id);
  return record
    ? { lot: restLotFrom(record), processVocabulary: restProcessVocabulary() }
    : null;
}

export function restCreateLot(input: CreateGreenLotRequest): GreenLotDetailResponse {
  const name = input.name.trim();
  if (data.greenLots.some((lot) => lot.name.toLowerCase() === name.toLowerCase()))
    throw new Error(`A lot named ${name} is already on the books.`);
  const record: GreenLotRecord = {
    id: `lot-${slugify(name)}`,
    name,
    slug: slugify(name),
    origin: input.origin ?? null,
    producer: input.producer ?? null,
    variety: input.variety ?? null,
    altitude: input.altitude ?? null,
    arrivalDate: input.arrivalDate ?? null,
    process: input.process ?? null,
    processSlug: input.process ? slugify(input.process) : null,
    remainingGrams: input.remainingGrams ?? 0,
    densityGramsPerLitre: input.densityGramsPerLitre ?? null,
    moisturePct: input.moisturePct ?? null,
  };
  data.greenLots.push(record);
  return { lot: restLotFrom(record), processVocabulary: restProcessVocabulary() };
}

/** Omitted leaves, null clears — the same rule the durable repository follows. */
export function restPatchLot(
  id: string,
  patch: PatchGreenLotRequest,
): GreenLotDetailResponse {
  const record = lotById(id);
  if (!record) throw new Error(`No green lot ${id}.`);
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (
      data.greenLots.some(
        (lot) => lot.id !== id && lot.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw new Error(`A lot named ${name} is already on the books.`);
    record.name = name;
    record.slug = slugify(name);
  }
  if (patch.origin !== undefined) record.origin = patch.origin;
  if (patch.producer !== undefined) record.producer = patch.producer;
  if (patch.variety !== undefined) record.variety = patch.variety;
  if (patch.altitude !== undefined) record.altitude = patch.altitude;
  if (patch.arrivalDate !== undefined) record.arrivalDate = patch.arrivalDate;
  if (patch.process !== undefined) {
    record.process = patch.process;
    record.processSlug = patch.process ? slugify(patch.process) : null;
  }
  if (patch.densityGramsPerLitre !== undefined)
    record.densityGramsPerLitre = patch.densityGramsPerLitre;
  if (patch.moisturePct !== undefined) record.moisturePct = patch.moisturePct;
  // Inventory is derived from roasts. It moves only when a caller says so.
  if (patch.remainingGrams !== undefined) record.remainingGrams = patch.remainingGrams;
  return { lot: restLotFrom(record), processVocabulary: restProcessVocabulary() };
}

export function restRoastContext(): RoastContext {
  return {
    nextBatch: nextBatchNumber(),
    lots: data.greenLots.map((lot) => ({
      id: lot.id,
      name: lot.name,
      slug: lot.slug,
      origin: lot.origin,
      process: lot.process,
      processSlug: lot.processSlug,
      remainingGrams: lot.remainingGrams,
    })),
    machines: data.roasters.map((machine) => ({
      id: machine.id,
      name: machine.name,
      active: machine.active,
    })),
  };
}

const historicalSnapshotFrom = (
  accepted: AcceptedRoastPlanSnapshot,
): HistoricalPlanSnapshot => {
  const resolvedPlan = accepted.resolution.resolvedPlan;
  if (!resolvedPlan) throw new Error("An accepted plan must be resolved.");
  return {
    decision: {
      heuristicId: accepted.resolution.decision.heuristicId,
      heuristicVersion: accepted.resolution.decision.heuristicVersion,
      machineBatchProfileId: accepted.resolution.machineBatchProfileId,
      profileRevision: accepted.resolution.profileRevision,
      cupGoal: accepted.resolution.cupGoal,
      finalChargeBias: accepted.resolution.decision.finalChargeBias,
      finalEarlyEnergyBias: accepted.resolution.decision.finalEarlyEnergyBias,
      ...(accepted.resolution.decision.batchPrior
        ? { batchPrior: accepted.resolution.decision.batchPrior }
        : {}),
    },
    resolvedPlan,
  };
};

export function restCreateRoast(input: CreateRoastRequest): CreateRoastResponse {
  const payload = logRoast(input);
  const record = roastById(payload.roast.id);
  mockEmpiricalRepository.ensureRoast(record.id, "REAL_ARTIFACT");
  if (input.plan) {
    const display = input.plan.display;
    record.plan = {
      chargeBias: display.chargeBias,
      cupGoal: display.cupGoal,
      chargeTempC: display.chargeTempC,
      drying: display.drying,
      maillard: display.maillard,
      development: display.development,
      deltaBtC: display.deltaBtC,
      referenceRoastId: display.referenceRoastId,
    };
    planningHistoryStore.replace({
      roastId: record.id,
      planSnapshot: historicalSnapshotFrom(input.plan),
      corrections: null,
      acceptedChange: input.plan.resolution.appliedChange,
      acceptedSnapshot: structuredClone(input.plan),
    });
  }
  const detail = restRoastDetail(record.id)!;
  return {
    roast: detail,
    affected: {
      greenLotRemainingGrams: payload.greenLot.remainingGrams,
      machineLastUsedAt: payload.roaster?.lastUsedAt ?? null,
      removedWorkItemId: payload.removedWorkItemId,
      createdWorkItemId: payload.createdWorkItem?.id ?? null,
    },
  };
}

export function restPatchRoast(id: string, patch: PatchRoastRequest): RoastDetailRest {
  if ("firstCrackSeconds" in patch || "dropSeconds" in patch || "atSeconds" in patch)
    throw new Error("Execution timing belongs to RoastEvents, not PATCH roast.");
  updateRoast({ id, ...patch });
  return restRoastDetail(id)!;
}

export { today };
