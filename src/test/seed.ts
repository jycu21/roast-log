import { slugify } from "../shared/lib/slug";
import { parseClock } from "../entities/measurement";
import type { RoastStatusValue } from "../entities/roast/status";
import type { OutcomeValue } from "../entities/roast/outcome";
import type {
  CuppingVerdictValue,
  RoastExecutionValue,
} from "../entities/roast/execution";
import type { AdvisorStateValue } from "../features/roasts/lib/advisor";
import type { TechnicalRoastAssessment } from "../entities/roast/technical-assessment";
import type { RoastOutcomeSnapshot } from "../entities/roast/sensory-outcome";
import { M10_CONFIG } from "../entities/roast/machine";
import { authoredStartingProfiles } from "../entities/roast/batch-profile";
import {
  planDefaults,
  type SavedPlanFields,
} from "../features/roasts/lib/roast-plan";
import {
  BASE_SCORE,
  CUP_ATTRIBUTES,
  type CupValues,
} from "../features/cupping/lib/sca-score";

/**
 * Demo data, ported from the Claude Design canvas (`Roast Log.dc.html`).
 *
 * Fourteen batches over ten days, five lots, three roasters — the same numbers
 * the design was composed against, so a ported component that looks wrong here
 * really is wrong rather than starved of plausible data.
 *
 * Stored the way the API stores it: raw measurements only. Weight loss,
 * development time and DTR are derived at read time in db.ts, never held as
 * fields (§6).
 */

const YEAR = 2026;
const MONTHS: Record<string, string> = {
  JAN: "01",
  FEB: "02",
  MAR: "03",
  APR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AUG: "08",
  SEP: "09",
  OCT: "10",
  NOV: "11",
  DEC: "12",
};

/** "01 AUG" → "2026-08-01". The design carried no year; the canvas is 2026. */
function isoDate(stamp: string): string {
  const [day, month] = stamp.split(" ");
  return `${YEAR}-${MONTHS[month ?? ""] ?? "01"}-${(day ?? "01").padStart(2, "0")}`;
}

/**
 * Spread a known total across the seven judged attributes.
 *
 * Ported verbatim from the design's `deriveCup`: the canvas stored one headline
 * score per batch and reconstructed a plausible sheet from it. Real cuppings
 * arrive attribute-by-attribute; this only ever runs over seed data.
 */
function deriveCup(total: number): CupValues {
  const target = total - BASE_SCORE;
  const base = Math.round((target / 7) * 4) / 4;
  const spread = [0.25, -0.25, 0, 0.5, -0.5, 0.25];
  const values = spread.map((offset) => base + offset);
  const sum = values.reduce((a, n) => a + n, 0);
  values.push(Math.round((target - sum) * 4) / 4);

  const result = {} as CupValues;
  CUP_ATTRIBUTES.forEach((attribute, index) => {
    result[attribute] = values[index] ?? 0;
  });
  return result;
}

interface SeedRoast {
  batch: string;
  date: string;
  roaster: string;
  green: number;
  out: number;
  bean: string;
  origin: string;
  process: string;
  charge: number;
  tp: string;
  dry: string;
  fc: string;
  drop: string;
  /** Bead temperatures at first crack and drop. ΔBT is their difference. */
  fcTemp: number;
  dropTemp: number;
  status: RoastStatusValue;
  score: number | null;
  notes: string;
  tags: string[];
}

const SEED_ROASTS: SeedRoast[] = [
  { batch: "14", date: "01 AUG", roaster: "Kaleido M10", green: 600, out: 512, bean: "Kenya Kiambu AA", origin: "Kenya", process: "Washed", charge: 213, tp: "1:04", dry: "5:08", fc: "8:22", drop: "9:38", fcTemp: 195, dropTemp: 201, status: "DRAFT", score: null, notes: "Not filled in yet — logged mid-roast from the machine.", tags: [] },
  { batch: "13", date: "01 AUG", roaster: "Kaleido M10", green: 600, out: 512, bean: "Colombia El Paraiso", origin: "Cauca", process: "Anaerobic", charge: 209, tp: "1:11", dry: "5:34", fc: "8:52", drop: "10:14", fcTemp: 194, dropTemp: 200, status: "RESTING", score: null, notes: "Rest 4 more days before cupping.", tags: [] },
  { batch: "12", date: "31 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Ethiopia Guji Uraga", origin: "Guji", process: "Natural", charge: 208, tp: "1:02", dry: "5:36", fc: "8:58", drop: "10:20", fcTemp: 196, dropTemp: 202, status: "READY", score: null, notes: "Rested 6 days. On the table Monday.", tags: [] },
  { batch: "11", date: "31 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Ethiopia Guji Uraga", origin: "Guji", process: "Natural", charge: 209, tp: "1:00", dry: "5:41", fc: "9:04", drop: "10:26", fcTemp: 195, dropTemp: 202, status: "CUPPED", score: 86.5, notes: "Blueberry compote, jasmine top note, syrupy. Slightly baked finish — drying ran long.", tags: ["Blueberry", "Jasmine", "Syrupy"] },
  { batch: "10", date: "29 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Kenya Kiambu AA", origin: "Kenya", process: "Washed", charge: 214, tp: "1:06", dry: "5:06", fc: "8:31", drop: "9:43", fcTemp: 196, dropTemp: 201, status: "CUPPED", score: 87.25, notes: "Blackcurrant, tomato leaf, hard candy sweetness. The one to copy.", tags: ["Blackcurrant", "Tomato leaf", "Juicy"] },
  { batch: "09", date: "29 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Guatemala Huehue", origin: "Huehuetenango", process: "Washed", charge: 212, tp: "1:08", dry: "6:04", fc: "9:12", drop: "10:28", fcTemp: 193, dropTemp: 197, status: "CUPPED", score: 84.0, notes: "Milk chocolate, green apple acidity, thin body. Stalled before first crack — marked by hand.", tags: ["Cocoa", "Apple", "Thin"] },
  { batch: "08", date: "28 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Colombia El Paraiso", origin: "Cauca", process: "Anaerobic", charge: 210, tp: "1:14", dry: "5:22", fc: "8:44", drop: "10:02", fcTemp: 195, dropTemp: 201, status: "CUPPED", score: 88.0, notes: "Lychee, rose, candied ginger. Ferment is loud but clean. Keep this profile.", tags: ["Lychee", "Rose", "Ferment"] },
  { batch: "07", date: "28 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Brazil Fazenda Rainha", origin: "Sul de Minas", process: "Pulped natural", charge: 211, tp: "0:58", dry: "5:20", fc: "8:40", drop: "10:06", fcTemp: 196, dropTemp: 203, status: "CUPPED", score: 83.5, notes: "Peanut, cane sugar, low acidity. Fine for the espresso blend base.", tags: ["Peanut", "Cane sugar"] },
  { batch: "06", date: "26 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Ethiopia Guji Uraga", origin: "Guji", process: "Natural", charge: 210, tp: "0:56", dry: "5:14", fc: "8:26", drop: "9:36", fcTemp: 197, dropTemp: 204, status: "CUPPED", score: 85.0, notes: "Strawberry, faint ash on the finish. Charge too hot for this lot.", tags: ["Strawberry", "Ashy"] },
  { batch: "05", date: "26 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Kenya Kiambu AA", origin: "Kenya", process: "Washed", charge: 213, tp: "1:07", dry: "5:12", fc: "8:34", drop: "9:52", fcTemp: 196, dropTemp: 202, status: "CUPPED", score: 86.0, notes: "Grapefruit, brown sugar, big body. A touch roasty at the end of the cup.", tags: ["Grapefruit", "Brown sugar"] },
  { batch: "04", date: "24 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Guatemala Huehue", origin: "Huehuetenango", process: "Washed", charge: 211, tp: "1:10", dry: "6:00", fc: "9:06", drop: "10:22", fcTemp: 194, dropTemp: 200, status: "CUPPED", score: 85.5, notes: "Caramel, red apple, almond. Rounder than batch 09 — the longer dev fixed it.", tags: ["Caramel", "Almond"] },
  { batch: "03", date: "24 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Brazil Fazenda Rainha", origin: "Sul de Minas", process: "Pulped natural", charge: 212, tp: "1:01", dry: "5:18", fc: "8:36", drop: "9:58", fcTemp: 195, dropTemp: 202, status: "CUPPED", score: 82.75, notes: "Flat. Green coffee is tired — last of this lot.", tags: ["Flat", "Woody"] },
  { batch: "02", date: "22 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Colombia El Paraiso", origin: "Cauca", process: "Anaerobic", charge: 209, tp: "1:12", dry: "5:30", fc: "8:48", drop: "10:12", fcTemp: 194, dropTemp: 201, status: "CUPPED", score: 86.75, notes: "Tropical, boozy, sweet. Slightly under — ferment reads muddled.", tags: ["Tropical", "Boozy"] },
  { batch: "01", date: "22 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Ethiopia Guji Uraga", origin: "Guji", process: "Natural", charge: 207, tp: "0:59", dry: "5:46", fc: "9:10", drop: "10:24", fcTemp: 196, dropTemp: 202, status: "CUPPED", score: 87.0, notes: "Benchmark roast. Blueberry, dark chocolate, dense sweetness.", tags: ["Blueberry", "Chocolate", "Dense"] },
];

const SEED_ROASTERS = [
  { id: "roaster-1", name: "Kaleido M10", type: "Fluid-bed / drum hybrid", active: true },
  { id: "roaster-2", name: "Kaleido M2", type: "Sample roaster", active: true },
  { id: "roaster-3", name: "Probat P12", type: "Drum", active: false },
];

/** Lot detail the roast rows do not carry. Keyed by bean name. */
const LOT_DETAIL: Record<
  string,
  { producer?: string; variety?: string; altitude?: string; arrivalDate?: string }
> = {
  "Kenya Kiambu AA": { producer: "Gatomboya Factory", variety: "SL28 / SL34", altitude: "1750 masl", arrivalDate: "2026-06-18" },
  "Colombia El Paraiso": { producer: "Diego Bermúdez", variety: "Castillo", altitude: "1850 masl", arrivalDate: "2026-06-30" },
  "Ethiopia Guji Uraga": { producer: "Uraga washing station", variety: "Heirloom", altitude: "2050 masl", arrivalDate: "2026-05-22" },
  "Guatemala Huehue": { producer: "Finca La Bolsa", variety: "Bourbon / Caturra", altitude: "1600 masl", arrivalDate: "2026-07-02" },
  "Brazil Fazenda Rainha": { producer: "Fazenda Rainha", variety: "Yellow Bourbon", altitude: "1150 masl", arrivalDate: "2026-04-11" },
};

/**
 * Measured properties, per lot.
 *
 * Guatemala Huehue's drying runs long on every batch — 09 at +39 s and 04 at
 * +35 s against the 600 g profile's 5:25 midpoint. That pair is the standing
 * "this lot disagrees with its neighbours" case on the Today board, and the
 * seed exists to make it appear without anyone having to log a roast first.
 *
 * Both were pushed out by ~12 s when drying moved from the heat-tolerance
 * table (5:00-5:20) onto the batch profile (5:15-5:35). The roasts did not
 * change; what they are judged against did, and the demo has to keep
 * demonstrating the state it was written for.
 */
const LOT_META: Record<
  string,
  {
    density: number;
    moisture: number;
  }
> = {
  "Kenya Kiambu AA": { density: 842, moisture: 10.4 },
  "Colombia El Paraiso": { density: 781, moisture: 11.2 },
  "Ethiopia Guji Uraga": { density: 724, moisture: 10.9 },
  "Guatemala Huehue": { density: 806, moisture: 10.6 },
  "Brazil Fazenda Rainha": { density: 758, moisture: 10.1 },
};

/**
 * Saved plans, by batch. Only batch 10 has one — every other roast falls back
 * to its BATCH PROFILE's own defaults, which is what exercises the strip's
 * "· profile default" hint.
 */
/** Every seeded roast is the M10 at 600 g — declared by the fixture, not inferred. */
const SEEDED_PROFILE = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 600,
)!;

const SEED_PLANS: Record<string, StoredPlan> = {
  "10": {
    ...planDefaults(SEEDED_PROFILE, "STRONGER", "FRUITY_BLACK"),
    referenceRoastId: null,
  },
};

/** Structured cupping outcomes, by batch. */
const SEED_OUTCOMES: Record<
  string,
  { primary: OutcomeValue; secondary?: OutcomeValue }
> = {
  "03": { primary: "FLAT" },
  "06": { primary: "ASHY", secondary: "THIN_BODY" },
  "09": { primary: "UNDERDEVELOPED" },
  "10": { primary: "SWEET_AND_CLEAR" },
  "11": { primary: "BAKED" },
};

/**
 * Batch 03's suggestion was accepted, which is what makes cupping batch 07 —
 * the next Brazil Fazenda Rainha roast — ask Better / Same / Worse.
 */
const SEED_ADVISOR: Record<string, AdvisorStateValue> = { "03": "ACCEPTED" };

/** Reference roasts and their verdicts. Batch 04 is filed but not yet cupped. */
const SEED_REFERENCES: Record<string, CuppingVerdictValue> = {
  "01": "APPROVED",
  "08": "APPROVED",
  "10": "APPROVED",
  "04": "NOT_YET_CUPPED",
};

/** Execution is a human judgement, never derived. Only batch 09 stalled. */
const SEED_STALLED = new Set(["09"]);

/** Green stock on hand, in grams, before any of the seed roasts are logged. */
const OPENING_STOCK = 15_000;

/* -- Record shapes. Raw storage only; nothing derived lives here. ----------- */

export interface RoasterRecord {
  id: string;
  name: string;
  type: string;
  active: boolean;
  /**
   * The name AUTHORED CONFIGURATION knows this machine by, kept apart from the
   * display name so a rename cannot detach it from its traits and its profiles.
   * Null for a machine added through the catalogue. Mirrors `machines.config_key`.
   */
  configKey: string | null;
}

export interface GreenLotRecord {
  id: string;
  name: string;
  slug: string;
  origin: string | null;
  producer: string | null;
  variety: string | null;
  altitude: string | null;
  arrivalDate: string | null;
  process: string | null;
  processSlug: string | null;
  remainingGrams: number;
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
}

export interface CuppingRecord extends CupValues {
  cuppedAt: string | null;
  /** Required on a real save; null only for seed rows cupped before outcomes. */
  primaryOutcome: OutcomeValue | null;
  secondaryOutcome: OutcomeValue | null;
  versusPrevious: "BETTER" | "SAME" | "WORSE" | null;
}

/**
 * A plan as stored: the targets plus which past roast it was copied from.
 *
 * The reference is held as an id rather than as targets, so re-reading a plan
 * shows the roast it came from even after that roast is corrected.
 */
export interface StoredPlan extends SavedPlanFields {
  referenceRoastId: string | null;
}

export interface RoastRecord {
  id: string;
  batch: string;
  roastDate: string;
  status: RoastStatusValue;
  greenLotId: string;
  roasterId: string | null;
  /**
   * THE numeric-evidence key. Null means "not recorded", which keeps the roast
   * visible everywhere and out of every numeric pool.
   *
   * A FIXTURE may declare this, as below — that is the fixture stating its own
   * intent, not the app inferring one. Deriving it from greenInGrams at runtime
   * is forbidden: 598 g is what the scale said, not what the roaster chose.
   */
  machineBatchProfileId: string | null;
  greenInGrams: number | null;
  roastedOutGrams: number | null;
  chargeTempC: number | null;
  turningPointSeconds: number | null;
  turningPointTempC: number | null;
  dryEndSeconds: number | null;
  /** Null on every seeded roast: nobody has ever measured this. */
  dryEndTempC: number | null;
  firstCrackSeconds: number | null;
  firstCrackTempC: number | null;
  dropSeconds: number | null;
  dropTempC: number | null;
  curvePhotoUrl: string | null;
  notes: string | null;
  tastingNotes: string[];
  cupping: CuppingRecord | null;
  plan: StoredPlan | null;
  execution: RoastExecutionValue;
  cuppingVerdict: CuppingVerdictValue;
  isReference: boolean;
  advisorState: AdvisorStateValue | null;
  /** Null for records created before the three-axis outcome model. */
  outcomeLearning: RoastOutcomeSnapshot<TechnicalRoastAssessment> | null;
}

export interface SeedData {
  roasters: RoasterRecord[];
  greenLots: GreenLotRecord[];
  roasts: RoastRecord[];
}

/**
 * Build a fresh copy of the demo dataset.
 *
 * Returns new objects every call so a mutating test cannot leak into the next
 * one — `beforeEach(() => db.reset())` depends on this.
 */
export function buildSeed(): SeedData {
  // Every seeded machine is an authored one, so its name IS its config key.
  const roasters: RoasterRecord[] = SEED_ROASTERS.map((r) => ({
    ...r,
    configKey: r.name,
  }));

  const lotsByName = new Map<string, GreenLotRecord>();
  for (const seed of SEED_ROASTS) {
    if (lotsByName.has(seed.bean)) continue;
    const detail = LOT_DETAIL[seed.bean] ?? {};
    const meta = LOT_META[seed.bean];
    lotsByName.set(seed.bean, {
      id: `lot-${slugify(seed.bean)}`,
      name: seed.bean,
      slug: slugify(seed.bean),
      origin: seed.origin,
      producer: detail.producer ?? null,
      variety: detail.variety ?? null,
      altitude: detail.altitude ?? null,
      arrivalDate: detail.arrivalDate ?? null,
      process: seed.process,
      processSlug: slugify(seed.process),
      remainingGrams: OPENING_STOCK,
      densityGramsPerLitre: meta?.density ?? null,
      moisturePct: meta?.moisture ?? null,
      // A lot with nothing measured still has to answer the tolerance question;
      // MEDIUM at LOW confidence is the "unsure" default the design describes.
    });
  }

  const roasterByName = new Map(roasters.map((r) => [r.name, r]));

  const roasts: RoastRecord[] = SEED_ROASTS.map((seed) => {
    const lot = lotsByName.get(seed.bean);
    if (!lot) throw new Error(`Seed lot missing for ${seed.bean}`);

    // Green stock reflects what these roasts consumed, so the lots tab agrees
    // with the log without anyone having to run a migration.
    lot.remainingGrams -= seed.green;

    return {
      id: `roast-${seed.batch}`,
      batch: seed.batch,
      roastDate: isoDate(seed.date),
      status: seed.status,
      greenLotId: lot.id,
      roasterId: roasterByName.get(seed.roaster)?.id ?? null,
      // Declared by the fixture: every seeded roast is the M10 at 600 g.
      machineBatchProfileId:
        seed.roaster === "Kaleido M10" && seed.green === 600 ? "Kaleido M10:600" : null,
      greenInGrams: seed.green,
      roastedOutGrams: seed.out,
      chargeTempC: seed.charge,
      turningPointSeconds: parseClock(seed.tp) ?? null,
      turningPointTempC: null,
      dryEndSeconds: parseClock(seed.dry) ?? null,
      dryEndTempC: null,
      firstCrackSeconds: parseClock(seed.fc) ?? null,
      firstCrackTempC: seed.fcTemp,
      dropSeconds: parseClock(seed.drop) ?? null,
      dropTempC: seed.dropTemp,
      curvePhotoUrl: null,
      notes: seed.notes,
      tastingNotes: [...seed.tags],
      cupping:
        seed.score === null
          ? null
          : {
              ...deriveCup(seed.score),
              cuppedAt: `${isoDate(seed.date)}T09:00:00.000Z`,
              primaryOutcome: SEED_OUTCOMES[seed.batch]?.primary ?? null,
              secondaryOutcome: SEED_OUTCOMES[seed.batch]?.secondary ?? null,
              versusPrevious: null,
            },
      plan: SEED_PLANS[seed.batch] ? { ...SEED_PLANS[seed.batch]! } : null,
      execution: SEED_STALLED.has(seed.batch) ? "STALLED" : "CLEAN",
      cuppingVerdict: SEED_REFERENCES[seed.batch] ?? "NOT_YET_CUPPED",
      isReference: seed.batch in SEED_REFERENCES,
      advisorState: SEED_ADVISOR[seed.batch] ?? null,
      outcomeLearning: null,
    };
  });

  return { roasters, greenLots: [...lotsByName.values()], roasts };
}

/** Vocabulary the type-to-find inputs offer. */
export const TASTING_NOTE_VOCABULARY = [
  "Almond", "Apple", "Apricot", "Ashy", "Bergamot", "Blackcurrant", "Blueberry",
  "Boozy", "Brown sugar", "Cane sugar", "Caramel", "Chocolate", "Cocoa",
  "Dense", "Ferment", "Flat", "Grapefruit", "Honey", "Jasmine", "Juicy",
  "Lychee", "Molasses", "Peach", "Peanut", "Rose", "Strawberry", "Syrupy",
  "Thin", "Tomato leaf", "Tropical", "Woody",
];

export const PROCESS_VOCABULARY = [
  "Washed", "Natural", "Honey", "Anaerobic", "Pulped natural", "Carbonic maceration",
];
