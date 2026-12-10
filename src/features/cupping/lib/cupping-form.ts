import type { CuppingForm, TastingNote } from "../../../shared/api/contracts";
import { NON_UNIFORM_CUP_PENALTY, DEFECTIVE_CUP_PENALTY, sca104Score } from "../../../entities/roast-log/maths";
import { FLAVOUR_WHEEL } from "./flavour-wheel";

export const ATTRIBUTES = [
  ["fragrance", "Fragrance"],
  ["aroma", "Aroma"],
  ["flavour", "Flavour"],
  ["aftertaste", "Aftertaste"],
  ["acidity", "Acidity"],
  ["sweetness", "Sweetness"],
  ["mouthfeel", "Mouthfeel"],
  ["overall", "Overall"],
] as const;

export type AttributeKey = (typeof ATTRIBUTES)[number][0];
export type AttributeScores = Record<AttributeKey, number | null>;

export const NOTE_LIMIT = 5;

export interface WheelMatch {
  word: string;
  family: string;
  group: string;
  color: string;
}

const WORDS: WheelMatch[] = FLAVOUR_WHEEL.flatMap((family) =>
  family.groups.flatMap((group) => group.words.map((word) => ({ word: word.name, family: family.name, group: group.name, color: word.color }))),
);

/** Floral › Black tea, or just the family when the group has the family's name. */
export const pathOf = (family: string, group: string | null): string =>
  group === null || family === group ? family : `${family} › ${group}`;

/** Wheel words whose word or group contains the search, after two letters. */
export const wheelMatches = (query: string, limit = 6): WheelMatch[] => {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  return WORDS.filter((w) => w.word.toLowerCase().includes(needle) || w.group.toLowerCase().includes(needle)).slice(0, limit);
};

export const colourOf = (note: TastingNote): string | null =>
  WORDS.find((w) => w.word.toLowerCase() === note.word.toLowerCase() && w.family === note.family)?.color
  ?? FLAVOUR_WHEEL.find((f) => f.name === note.family)?.groups.find((g) => g.name === note.group)?.color
  ?? null;

export const hasNote = (notes: readonly TastingNote[], word: string): boolean =>
  notes.some((note) => note.word.toLowerCase() === word.trim().toLowerCase());

/** Adds a note unless the list is full or already has the word. */
export const addNote = (notes: readonly TastingNote[], note: TastingNote): TastingNote[] =>
  notes.length >= NOTE_LIMIT || hasNote(notes, note.word) ? [...notes] : [...notes, { ...note, word: note.word.trim().toLowerCase() }];

/** How many notes fall in each family of the wheel. */
export const familyCounts = (notes: readonly TastingNote[]): Record<string, number> =>
  notes.reduce<Record<string, number>>((counts, note) => {
    if (note.family !== null) counts[note.family] = (counts[note.family] ?? 0) + 1;
    return counts;
  }, {});

/** Relative luminance, 0 for black to 1 for white. */
export const luminance = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
};

/** Ink or white, whichever reads on the colour. */
export const textOn = (hex: string): string => (luminance(hex) > 0.18 ? "#161512" : "#FFFFFF");

/** The family colour faded towards the card, for a family with no notes yet. */
export const faded = (hex: string, amount = 0.22): string => {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number, paper: number) => Math.round(c * amount + paper * (1 - amount));
  return `rgb(${mix(n >> 16, 246)},${mix((n >> 8) & 255, 246)},${mix(n & 255, 242)})`;
};

/** The score once all eight attributes are picked; a 5-cup set takes off its non-uniform and defective cups. */
export const scoreOf = (scores: AttributeScores, cups: 1 | 5, nonUniform: number, defective: number) => {
  const values = ATTRIBUTES.map(([key]) => scores[key]);
  if (values.some((v) => v === null)) return null;
  return sca104Score(values as number[], cups === 5 ? { nonUniform, defective } : {});
};

/** Template: 0.65625 × {sum} + 52.75 = {raw}, with the cup penalties shown when a 5-cup set has any. */
export const workingLine = (sum: number, raw: number, penalty: number): string =>
  penalty === 0
    ? `0.65625 × ${sum} + 52.75 = ${raw.toFixed(2)}`
    : `0.65625 × ${sum} + 52.75 − ${penalty} = ${raw.toFixed(2)}`;

export const penaltyOf = (cups: 1 | 5, nonUniform: number, defective: number): number =>
  cups === 5 ? NON_UNIFORM_CUP_PENALTY * nonUniform + DEFECTIVE_CUP_PENALTY * defective : 0;

/** Up to two picks: tapping a third does nothing until one is taken off. */
export const toggleUpToTwo = <T,>(list: readonly T[], item: T): T[] =>
  list.includes(item) ? list.filter((x) => x !== item) : list.length >= 2 ? [...list] : [...list, item];

export const attributesOf = (form: Pick<CuppingForm, "attributes"> | null): AttributeScores =>
  Object.fromEntries(ATTRIBUTES.map(([key]) => [key, form?.attributes[key] ?? null])) as AttributeScores;

/** The nine families round the wheel, 40° each, Floral at the top. */
export const wheelSegments = (centre = 140, outer = 134, inner = 58) =>
  FLAVOUR_WHEEL.map((family, index) => {
    const from = ((-110 + index * 40) * Math.PI) / 180;
    const to = from + (40 * Math.PI) / 180;
    const mid = (from + to) / 2;
    const at = (r: number, a: number) => `${(centre + r * Math.cos(a)).toFixed(1)} ${(centre + r * Math.sin(a)).toFixed(1)}`;
    return {
      family,
      d: `M${at(outer, from)}A${outer} ${outer} 0 0 1 ${at(outer, to)}L${at(inner, to)}A${inner} ${inner} 0 0 0 ${at(inner, from)}Z`,
      labelX: centre + 96 * Math.cos(mid),
      labelY: centre + 96 * Math.sin(mid) + 3.5,
    };
  });

const SHORT: Record<string, string> = { "Sour/Fermented": "Sour/Ferm.", "Green/Vegetative": "Green/Veg." };
export const wheelLabel = (family: string): string => SHORT[family] ?? family;
