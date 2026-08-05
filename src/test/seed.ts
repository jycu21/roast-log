import { slugify } from "../shared/lib/slug";
import { parseClock } from "../entities/measurement";
import type { RoastStatusValue } from "../entities/roast/status";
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
  status: RoastStatusValue;
  score: number | null;
  notes: string;
  tags: string[];
}

const SEED_ROASTS: SeedRoast[] = [
  { batch: "14", date: "01 AUG", roaster: "Kaleido M10", green: 600, out: 512, bean: "Kenya Kiambu AA", origin: "Kenya", process: "Washed", charge: 198, tp: "1:04", dry: "4:52", fc: "8:06", drop: "9:44", status: "DRAFT", score: null, notes: "Not filled in yet — logged mid-roast from the machine.", tags: [] },
  { batch: "13", date: "01 AUG", roaster: "Kaleido M10", green: 600, out: 512, bean: "Colombia El Paraiso", origin: "Cauca", process: "Anaerobic", charge: 192, tp: "1:11", dry: "5:10", fc: "8:40", drop: "10:22", status: "RESTING", score: null, notes: "Rest 4 more days before cupping.", tags: [] },
  { batch: "12", date: "31 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Ethiopia Guji Uraga", origin: "Guji", process: "Natural", charge: 196, tp: "1:02", dry: "4:40", fc: "7:58", drop: "9:36", status: "READY", score: null, notes: "Rested 6 days. On the table Monday.", tags: [] },
  { batch: "11", date: "31 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Ethiopia Guji Uraga", origin: "Guji", process: "Natural", charge: 202, tp: "1:00", dry: "4:28", fc: "7:34", drop: "9:20", status: "CUPPED", score: 86.5, notes: "Blueberry compote, jasmine top note, syrupy. Slightly baked finish — dry phase ran long.", tags: ["Blueberry", "Jasmine", "Syrupy"] },
  { batch: "10", date: "29 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Kenya Kiambu AA", origin: "Kenya", process: "Washed", charge: 198, tp: "1:06", dry: "4:46", fc: "8:12", drop: "9:58", status: "CUPPED", score: 87.25, notes: "Blackcurrant, tomato leaf, hard candy sweetness. Best of the three so far.", tags: ["Blackcurrant", "Tomato leaf", "Juicy"] },
  { batch: "09", date: "29 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Guatemala Huehue", origin: "Huehuetenango", process: "Washed", charge: 194, tp: "1:08", dry: "5:02", fc: "8:30", drop: "10:06", status: "CUPPED", score: 84.0, notes: "Milk chocolate, green apple acidity, thin body. Underdeveloped — push DTR to 19%.", tags: ["Cocoa", "Apple", "Thin"] },
  { batch: "08", date: "28 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Colombia El Paraiso", origin: "Cauca", process: "Anaerobic", charge: 190, tp: "1:14", dry: "5:18", fc: "8:52", drop: "10:44", status: "CUPPED", score: 88.0, notes: "Lychee, rose, candied ginger. Ferment is loud but clean. Keep this profile.", tags: ["Lychee", "Rose", "Ferment"] },
  { batch: "07", date: "28 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Brazil Fazenda Rainha", origin: "Sul de Minas", process: "Pulped natural", charge: 200, tp: "0:58", dry: "4:20", fc: "7:26", drop: "9:04", status: "CUPPED", score: 83.5, notes: "Peanut, cane sugar, low acidity. Fine for the espresso blend base.", tags: ["Peanut", "Cane sugar"] },
  { batch: "06", date: "26 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Ethiopia Guji Uraga", origin: "Guji", process: "Natural", charge: 204, tp: "0:56", dry: "4:14", fc: "7:20", drop: "8:48", status: "CUPPED", score: 85.0, notes: "Strawberry, faint ash on the finish. Charge too hot.", tags: ["Strawberry", "Ashy"] },
  { batch: "05", date: "26 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Kenya Kiambu AA", origin: "Kenya", process: "Washed", charge: 196, tp: "1:07", dry: "4:50", fc: "8:18", drop: "10:12", status: "CUPPED", score: 86.0, notes: "Grapefruit, brown sugar, big body. A touch roasty at the end of the cup.", tags: ["Grapefruit", "Brown sugar"] },
  { batch: "04", date: "24 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Guatemala Huehue", origin: "Huehuetenango", process: "Washed", charge: 192, tp: "1:10", dry: "5:06", fc: "8:34", drop: "10:26", status: "CUPPED", score: 85.5, notes: "Caramel, red apple, almond. Rounder than batch 09 — the longer dev fixed it.", tags: ["Caramel", "Almond"] },
  { batch: "03", date: "24 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Brazil Fazenda Rainha", origin: "Sul de Minas", process: "Pulped natural", charge: 198, tp: "1:01", dry: "4:26", fc: "7:38", drop: "9:16", status: "CUPPED", score: 82.75, notes: "Flat. Green coffee is tired — last of this lot.", tags: ["Flat", "Woody"] },
  { batch: "02", date: "22 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Colombia El Paraiso", origin: "Cauca", process: "Anaerobic", charge: 194, tp: "1:12", dry: "5:14", fc: "8:46", drop: "10:30", status: "CUPPED", score: 86.75, notes: "Tropical, boozy, sweet. Slightly under — ferment reads muddled.", tags: ["Tropical", "Boozy"] },
  { batch: "01", date: "22 JUL", roaster: "Kaleido M10", green: 600, out: 512, bean: "Ethiopia Guji Uraga", origin: "Guji", process: "Natural", charge: 200, tp: "0:59", dry: "4:32", fc: "7:44", drop: "9:28", status: "CUPPED", score: 87.0, notes: "Benchmark roast. Blueberry, dark chocolate, dense sweetness.", tags: ["Blueberry", "Chocolate", "Dense"] },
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

/** Green stock on hand, in grams, before any of the seed roasts are logged. */
const OPENING_STOCK = 15_000;

/* -- Record shapes. Raw storage only; nothing derived lives here. ----------- */

export interface RoasterRecord {
  id: string;
  name: string;
  type: string;
  active: boolean;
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
}

export interface CuppingRecord extends CupValues {
  cuppedAt: string | null;
}

export interface RoastRecord {
  id: string;
  batch: string;
  roastDate: string;
  status: RoastStatusValue;
  greenLotId: string;
  roasterId: string | null;
  greenInGrams: number | null;
  roastedOutGrams: number | null;
  chargeTempC: number | null;
  turningPointSeconds: number | null;
  turningPointTempC: number | null;
  dryEndSeconds: number | null;
  firstCrackSeconds: number | null;
  firstCrackTempC: number | null;
  dropSeconds: number | null;
  dropTempC: number | null;
  curvePhotoUrl: string | null;
  notes: string | null;
  tastingNotes: string[];
  cupping: CuppingRecord | null;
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
  const roasters: RoasterRecord[] = SEED_ROASTERS.map((r) => ({ ...r }));

  const lotsByName = new Map<string, GreenLotRecord>();
  for (const seed of SEED_ROASTS) {
    if (lotsByName.has(seed.bean)) continue;
    const detail = LOT_DETAIL[seed.bean] ?? {};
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
      greenInGrams: seed.green,
      roastedOutGrams: seed.out,
      chargeTempC: seed.charge,
      turningPointSeconds: parseClock(seed.tp) ?? null,
      turningPointTempC: null,
      dryEndSeconds: parseClock(seed.dry) ?? null,
      firstCrackSeconds: parseClock(seed.fc) ?? null,
      firstCrackTempC: null,
      dropSeconds: parseClock(seed.drop) ?? null,
      dropTempC: null,
      curvePhotoUrl: null,
      notes: seed.notes,
      tastingNotes: [...seed.tags],
      cupping:
        seed.score === null
          ? null
          : { ...deriveCup(seed.score), cuppedAt: `${isoDate(seed.date)}T09:00:00.000Z` },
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
