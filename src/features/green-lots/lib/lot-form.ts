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

export const displayTitle = (lot: Pick<LotFields, "name" | "shortName">): string => lotTitle(lot);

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

/** The lot fields that offer what earlier lots used. */
export type SuggestedField = "origin" | "region" | "variety" | "supplier" | "cropYear" | "altitudeMin" | "altitudeMax";

const valueOf = (lot: Lot, field: SuggestedField): string | null => {
  if (field === "altitudeMin") return lot.altitudeMinM === null ? null : String(lot.altitudeMinM);
  if (field === "altitudeMax") return lot.altitudeMaxM === null ? null : String(lot.altitudeMaxM);
  return lot[field];
};

/** Every value earlier lots used for a field, one spelling each, in order. Origins start from the usual countries. */
export const suggestionsFor = (lots: readonly Lot[], field: SuggestedField): string[] => {
  const seen = new Map<string, string>();
  for (const value of [...lots.map((lot) => valueOf(lot, field)), ...(field === "origin" ? SEED_ORIGINS : [])]) {
    const trimmed = value?.trim();
    if (trimmed && !seen.has(trimmed.toLowerCase())) seen.set(trimmed.toLowerCase(), trimmed);
  }
  const values = [...seen.values()];
  return field === "altitudeMin" || field === "altitudeMax"
    ? values.sort((a, b) => Number(a) - Number(b))
    : values.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
};

/** The existing spelling of a typed value, so "rwanda" files under "Rwanda"; anything new stays as typed. */
export const existingSpelling = (values: readonly string[], text: string): string =>
  values.find((value) => value.toLowerCase() === text.trim().toLowerCase()) ?? text;

export interface LotDraft {
  name: string;
  shortName: string;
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

export const draftOf = (lot: Lot | null, today: string): LotDraft => ({
  name: lot?.name ?? "",
  shortName: lot?.shortName ?? "",
  origin: lot?.origin ?? "",
  region: lot?.region ?? "",
  variety: lot?.variety ?? "",
  altitudeMin: lot?.altitudeMinM == null ? "" : String(lot.altitudeMinM),
  altitudeMax: lot?.altitudeMaxM == null ? "" : String(lot.altitudeMaxM),
  supplier: lot?.supplier ?? "",
  cropYear: lot?.cropYear ?? "",
  received: formatDay(lot?.receivedDate ?? today),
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
      shortName: text(draft.shortName),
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
