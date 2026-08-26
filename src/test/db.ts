import {
  buildSeed,
  PROCESS_VOCABULARY,
  TASTING_NOTE_VOCABULARY,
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
  type BiasValue,
  type MachineBatchProfile,
} from "../entities/roast/batch-profile";
import type { RoastStatusValue } from "../entities/roast/status";
import { approvesOnSave, type OutcomeValue } from "../entities/roast/outcome";
import {
  formatRange,
  type TargetRange,
} from "../entities/measurement";
import { resolvePlan } from "../features/roasts/lib/roast-plan";
import { advisorCard } from "../features/roasts/lib/advisor";
import {
  getObservedEvidence,
  type EvidenceRoast,
} from "../features/roasts/lib/observed-evidence";
import {
  deltaBtC,
  dryDeltaSeconds,
  DRY_TOLERANCE_SECONDS,
} from "../features/roasts/lib/comparison-strip";
import type { CupGoalValue } from "../entities/roast/cup-goal";
import type { RoastExecutionValue } from "../entities/roast/execution";
import type { AdvisorStateValue } from "../features/roasts/lib/advisor";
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
}

let planningHistory: RoastPlanningHistoryState[] = [];

export function resetDb(): void {
  data = buildSeed();
  sequence = data.roasts.length;
  profiles = authoredStartingProfiles(M10_CONFIG);
  planningHistory = [];
}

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
  const fc = roast.firstCrackSeconds;
  const drop = roast.dropSeconds;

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

  const config = MACHINE_CONFIGS[record.name];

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
    firstCrackSeconds: record.firstCrackSeconds,
    firstCrackTempC: record.firstCrackTempC,
    dropSeconds: record.dropSeconds,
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
    execution: record.execution,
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

export function queryGreenLot(id: string) {
  const record = lotById(id);
  return record ? shapeGreenLot(record) : null;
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

/**
 * ΔBT evidence from this roaster's own history.
 *
 * Lives here rather than in the client for the §6 reason: the client holds a
 * FILTERED list, and evidence computed from whatever happens to be on screen is
 * worse than no evidence at all.
 */
export function queryObservedDeltaBt(args: {
  machineBatchProfileId: string;
  cupGoal: CupGoalValue;
  excludeRoastId?: string | null;
}) {
  const candidates: EvidenceRoast[] = data.roasts.map((roast) => ({
    id: roast.id,
    greenLotId: roast.greenLotId,
    // The profile the roaster CHOSE, never one inferred from what the scale
    // read. Comparing greenInGrams pooled a Probat P12 roast at 600 g with a
    // Kaleido M10 roast at 600 g and averaged their probe readings.
    machineBatchProfileId: roast.machineBatchProfileId,
    // A roast's goal is the one it was planned against; unplanned roasts
    // cannot be attributed to a goal and drop out of every comparison.
    cupGoal: roast.plan?.cupGoal ?? null,
    value: deltaBtC(roast.firstCrackTempC, roast.dropTempC) ?? null,
    primaryOutcome: roast.cupping?.primaryOutcome ?? null,
    approved: roast.cuppingVerdict === "APPROVED",
  }));

  const evidence = getObservedEvidence({
    target: {
      id: args.excludeRoastId ?? "",
      greenLotId: "",
      machineBatchProfileId: args.machineBatchProfileId,
      cupGoal: args.cupGoal,
    },
    candidates,
  });

  const group = (g: (typeof evidence)["approved"]) => ({
    __typename: "EvidenceGroup" as const,
    ...g,
  });

  return {
    __typename: "ObservedEvidence" as const,
    approved: group(evidence.approved),
    rejectedUnder: group(evidence.rejectedUnder),
    rejectedOver: group(evidence.rejectedOver),
    excludedCount: evidence.excludedCount,
  };
}

/* -- Plan, execution and advisor mutations --------------------------------- */

const roastById = (id: string): RoastRecord => {
  const record = data.roasts.find((r) => r.id === id);
  if (!record) throw new Error(`No roast ${id}`);
  return record;
};

export function saveRoastPlan(input: {
  roastId: string;
  chargeBias: BiasValue;
  cupGoal: CupGoalValue;
  chargeTempC: TargetRange;
  drying: TargetRange;
  maillard: TargetRange;
  development: TargetRange;
  deltaBtC: TargetRange;
  referenceRoastId?: string | null;
}) {
  const record = roastById(input.roastId);
  // Stored as a snapshot: re-filing the lot later must not rewrite this.
  record.plan = {
    chargeBias: input.chargeBias,
    cupGoal: input.cupGoal,
    chargeTempC: input.chargeTempC,
    drying: input.drying,
    maillard: input.maillard,
    development: input.development,
    deltaBtC: input.deltaBtC,
    // A plan may not reference itself; the picker cannot offer it, but a
    // hand-written mutation could.
    referenceRoastId:
      input.referenceRoastId && input.referenceRoastId !== input.roastId
        ? input.referenceRoastId
        : null,
  };
  return { __typename: "RoastPlanPayload" as const, roast: shapeRoast(record) };
}

export function clearRoastPlan(roastId: string) {
  const record = roastById(roastId);
  record.plan = null;
  return { __typename: "RoastPlanPayload" as const, roast: shapeRoast(record) };
}

export function setRoastExecution(input: {
  roastId: string;
  execution: RoastExecutionValue;
}) {
  const record = roastById(input.roastId);
  record.execution = input.execution;
  return { __typename: "RoastPayload" as const, roast: shapeRoast(record) };
}

export function setAdvisorState(input: {
  roastId: string;
  state: AdvisorStateValue;
}) {
  const record = roastById(input.roastId);
  record.advisorState = input.state;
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

export const queryTastingNoteVocabulary = () => {
  const used = new Set(data.roasts.flatMap((r) => r.tastingNotes));
  return [...new Set([...TASTING_NOTE_VOCABULARY, ...used])].sort();
};

export const queryProcessVocabulary = () => {
  const used = new Set(
    data.greenLots.map((l) => l.process).filter((p): p is string => p !== null),
  );
  return [...new Set([...PROCESS_VOCABULARY, ...used])]
    .sort()
    .map((label) => ({
      __typename: "ProcessOption" as const,
      slug: slugify(label),
      label,
    }));
};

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

  for (const [key, value] of Object.entries(input)) {
    if (key === "id" || value === undefined) continue;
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
    record.firstCrackSeconds != null &&
    record.dropSeconds != null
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

export function recordCupping(input: {
  roastId: string;
  score: CupValues;
  notes?: string | null;
  tastingNotes?: string[] | null;
  primaryOutcome: OutcomeValue;
  secondaryOutcome?: OutcomeValue | null;
  versusPrevious?: "BETTER" | "SAME" | "WORSE" | null;
}) {
  const record = data.roasts.find((r) => r.id === input.roastId);
  if (!record) throw new Error(`No roast ${input.roastId}`);

  record.cupping = {
    ...input.score,
    cuppedAt: new Date().toISOString(),
    primaryOutcome: input.primaryOutcome,
    secondaryOutcome: input.secondaryOutcome ?? null,
    versusPrevious: input.versusPrevious ?? null,
  };
  record.status = "CUPPED";
  // A primary outcome of "Sweet & clear" approves the batch as worth
  // repeating; anything else rejects it. Only meaningful on a reference roast.
  if (record.isReference) {
    record.cuppingVerdict = approvesOnSave(input.primaryOutcome)
      ? "APPROVED"
      : "REJECTED";
  }
  if (input.notes !== undefined && input.notes !== null) record.notes = input.notes;
  if (input.tastingNotes) record.tastingNotes = [...input.tastingNotes];

  const lot = lotById(record.greenLotId);
  if (!lot) throw new Error(`Roast ${record.id} references a missing lot`);

  return {
    __typename: "RecordCuppingPayload" as const,
    roast: shapeRoast(record),
    greenLot: shapeGreenLot(lot),
    removedWorkItemId: `work-${record.id}`,
  };
}

export interface GreenLotInputArgs {
  name: string;
  origin?: string | null;
  producer?: string | null;
  variety?: string | null;
  altitude?: string | null;
  arrivalDate?: string | null;
  process?: string | null;
  remainingGrams?: number | null;
  densityGramsPerLitre?: number | null;
  moisturePct?: number | null;
}

export function createGreenLot(input: GreenLotInputArgs) {
  const record: GreenLotRecord = {
    id: `lot-${slugify(input.name)}`,
    name: input.name,
    slug: slugify(input.name),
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
  return {
    __typename: "GreenLotPayload" as const,
    greenLot: shapeGreenLot(record),
    affectedRoasts: [],
  };
}

export function updateGreenLot(id: string, input: GreenLotInputArgs) {
  const record = lotById(id);
  if (!record) throw new Error(`No green lot ${id}`);

  const renamed = record.name !== input.name;

  record.name = input.name;
  record.slug = slugify(input.name);
  record.origin = input.origin ?? null;
  record.producer = input.producer ?? null;
  record.variety = input.variety ?? null;
  record.altitude = input.altitude ?? null;
  record.arrivalDate = input.arrivalDate ?? null;
  record.process = input.process ?? null;
  record.processSlug = input.process ? slugify(input.process) : null;
  if (input.remainingGrams != null) record.remainingGrams = input.remainingGrams;

  // Density and moisture are nullable measurements: an explicit null clears
  // the reading, which is why these assign rather than guarding on != null.
  record.densityGramsPerLitre = input.densityGramsPerLitre ?? null;
  record.moisturePct = input.moisturePct ?? null;

  // Tolerance and confidence are non-null on the record, so absent means
  // "leave what the server holds" — a partial update cannot silently re-file
  // a lot's tolerance.

  // Renaming a lot changes what every roast under it displays. Return them so
  // the cache can patch in place instead of refetching the log.
  const affected = renamed
    ? data.roasts.filter((r) => r.greenLotId === record.id)
    : [];

  return {
    __typename: "GreenLotPayload" as const,
    greenLot: shapeGreenLot(record),
    affectedRoasts: affected.map(shapeRoast),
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
  };
  data.roasters.push(record);
  return {
    __typename: "RoasterPayload" as const,
    roaster: shapeRoaster(record),
  };
}

export function updateRoaster(
  id: string,
  input: { name: string; type?: string | null; active?: boolean | null },
) {
  const record = data.roasters.find((r) => r.id === id);
  if (!record) throw new Error(`No roaster ${id}`);
  record.name = input.name;
  if (input.type != null) record.type = input.type;
  if (input.active != null) record.active = input.active;
  return {
    __typename: "RoasterPayload" as const,
    roaster: shapeRoaster(record),
  };
}

export function deleteRoaster(id: string) {
  const inUse = data.roasts.some((r) => r.roasterId === id);
  if (inUse) {
    throw new Error(
      "This roaster is attached to logged roasts. Retire it instead of deleting it.",
    );
  }
  const index = data.roasters.findIndex((r) => r.id === id);
  if (index === -1) throw new Error(`No roaster ${id}`);
  data.roasters.splice(index, 1);
  return {
    __typename: "DeleteRoasterPayload" as const,
    deletedRoasterId: id,
  };
}

export function nextBatchNumber(): string {
  return String(sequence + 1).padStart(2, "0");
}

export { today };
