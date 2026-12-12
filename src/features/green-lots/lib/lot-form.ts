import type { Lot, LotFields } from "../../../shared/api/contracts";
import { formatDay, lotTitle, parseDay } from "../../../entities/roast-log/display";

export { formatDay, parseDay };


/** 10000 → "10 000" */
export const formatGrams = (grams: number): string => String(grams).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** "10 000", "10,000" or "10000". Undefined when it is not a whole positive weight. */
export const parseGrams = (text: string): number | null | undefined => {
  const digits = text.replace(/[\s,]/g, "");
  if (digits === "") return null;
  return /^\d+$/.test(digits) && Number(digits) > 0 ? Number(digits) : undefined;
};

/** Blank is nothing; anything else must be a positive number. */
export const parseOptionalNumber = (text: string, integer = false): number | null | undefined => {
  const trimmed = text.trim().replace(",", ".");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0 || (integer && !Number.isInteger(value))) return undefined;
  return value;
};

/** RWANDA · WASHED · 2025/26 CROP */
export const titleLine = (lot: Pick<LotFields, "origin" | "process" | "cropYear">): string =>
  [lot.origin, lot.process, lot.cropYear === null ? null : `${lot.cropYear} crop`]
    .filter((part): part is string => part !== null && part.trim() !== "")
    .join(" · ")
    .toUpperCase();

export const displayTitle = (lot: Pick<LotFields, "name">): string => lotTitle(lot);

export const matchingProcesses = (processes: readonly string[], query: string): string[] => {
  const needle = query.trim().toLowerCase();
  return needle === "" ? [...processes] : processes.filter((p) => p.toLowerCase().includes(needle));
};

/** The search can become a new process when nothing already has that name. */
export const canAddProcess = (processes: readonly string[], query: string): boolean =>
  query.trim() !== "" && !processes.some((p) => p.toLowerCase() === query.trim().toLowerCase());

/** Where green coffee usually comes from, so the first lot already has a list to pick from. */
export const SEED_ORIGINS = [
  "Bolivia", "Brazil", "Burundi", "China", "Colombia", "Costa Rica", "DR Congo", "Ecuador", "El Salvador",
  "Ethiopia", "Guatemala", "Honduras", "India", "Indonesia", "Jamaica", "Kenya", "Laos", "Malawi", "Malaysia",
  "Mexico", "Myanmar", "Nicaragua", "Panama", "Papua New Guinea", "Peru", "Philippines", "Rwanda", "Taiwan",
  "Tanzania", "Thailand", "Uganda", "Vietnam", "Yemen", "Zambia",
];

/** The lot fields picked from what earlier lots used. */
export type SuggestedField = "origin" | "region" | "variety" | "supplier" | "cropYear";

const same = (a: string | null, b: string) => a !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Every value earlier lots used for a field, one spelling each, sorted. Origins start from the
 * usual countries. Regions are the ones used with the picked origin, so Ethiopia offers Guji,
 * not Huila; with no origin picked, every region.
 */
export const suggestionsFor = (lots: readonly Lot[], field: SuggestedField, origin = ""): string[] => {
  const from = field === "region" && origin.trim() !== "" ? lots.filter((lot) => same(lot.origin, origin)) : lots;
  const seen = new Map<string, string>();
  for (const value of [...from.map((lot) => lot[field]), ...(field === "origin" ? SEED_ORIGINS : [])]) {
    const trimmed = value?.trim();
    if (trimmed && !seen.has(trimmed.toLowerCase())) seen.set(trimmed.toLowerCase(), trimmed);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
};

export interface LotDraft {
  name: string;
  origin: string;
  region: string;
  variety: string;
  altitudeMin: string;
  altitudeMax: string;
  supplier: string;
  cropYear: string;
  received: string;
  process: string | null;
  tracked: boolean;
  receivedGrams: string;
  density: string;
  moisture: string;
}

export const draftOf = (lot: Lot | null): LotDraft => ({
  name: lot?.name ?? "",
  origin: lot?.origin ?? "",
  region: lot?.region ?? "",
  variety: lot?.variety ?? "",
  altitudeMin: lot?.altitudeMinM == null ? "" : String(lot.altitudeMinM),
  altitudeMax: lot?.altitudeMaxM == null ? "" : String(lot.altitudeMaxM),
  supplier: lot?.supplier ?? "",
  cropYear: lot?.cropYear ?? "",
  received: lot?.receivedDate == null ? "" : formatDay(lot.receivedDate),
  process: lot?.process ?? null,
  tracked: lot === null || lot.receivedGrams !== null,
  receivedGrams: lot?.receivedGrams == null ? "" : formatGrams(lot.receivedGrams),
  density: lot?.densityGramsPerLitre == null ? "" : String(lot.densityGramsPerLitre),
  moisture: lot?.moisturePct == null ? "" : String(lot.moisturePct),
});

export type DraftField = keyof LotDraft;

const text = (value: string) => (value.trim() === "" ? null : value.trim());

/** The fields to send, or the fields that cannot be read. */
export const fieldsOf = (draft: LotDraft): { ok: true; fields: LotFields } | { ok: false; invalid: DraftField[] } => {
  const altitudeMinM = parseOptionalNumber(draft.altitudeMin, true);
  const altitudeMaxM = parseOptionalNumber(draft.altitudeMax, true);
  const receivedDate = parseDay(draft.received);
  const receivedGrams = draft.tracked ? parseGrams(draft.receivedGrams) : null;
  const densityGramsPerLitre = parseOptionalNumber(draft.density);
  const moisturePct = parseOptionalNumber(draft.moisture);
  const invalid: DraftField[] = [];
  if (draft.name.trim() === "") invalid.push("name");
  if (altitudeMinM === undefined) invalid.push("altitudeMin");
  if (altitudeMaxM === undefined) invalid.push("altitudeMax");
  if (altitudeMinM && altitudeMaxM && altitudeMinM > altitudeMaxM) invalid.push("altitudeMax");
  if (receivedDate === undefined) invalid.push("received");
  if (receivedGrams === undefined) invalid.push("receivedGrams");
  if (densityGramsPerLitre === undefined) invalid.push("density");
  if (moisturePct === undefined) invalid.push("moisture");
  if (invalid.length > 0) return { ok: false, invalid };
  return {
    ok: true,
    fields: {
      name: draft.name.trim(),
      origin: text(draft.origin),
      region: text(draft.region),
      variety: text(draft.variety),
      altitudeMinM: altitudeMinM ?? null,
      altitudeMaxM: altitudeMaxM ?? null,
      supplier: text(draft.supplier),
      cropYear: text(draft.cropYear),
      receivedDate: receivedDate ?? null,
      process: draft.process,
      receivedGrams: receivedGrams ?? null,
      densityGramsPerLitre: densityGramsPerLitre ?? null,
      moisturePct: moisturePct ?? null,
    },
  };
};
