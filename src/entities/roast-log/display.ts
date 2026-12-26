/**
 * How the roast log writes its numbers and days. Tables show "—" for a value
 * nobody recorded, as the design does.
 */
import { formatClock } from "../run-sheet/run-sheet";
import { weightLossFraction } from "../../shared/lib/roast-ratios";

export const BLANK = "—";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const parts = (iso: string) => {
  const [year = "", month = "1", day = ""] = iso.slice(0, 10).split("-");
  return { year, month: MONTHS[Number(month) - 1] ?? "", monthNumber: month, day };
};

/** 2026-12-02 → 02 Dec 2026 */
export const formatDay = (iso: string): string => {
  const { year, month, day } = parts(iso);
  return `${day} ${month} ${year}`;
};

/** 2026-12-08 → 08 Dec */
export const shortDay = (iso: string): string => {
  const { month, day } = parts(iso);
  return `${day} ${month}`;
};

/** 2026-12-12 → 12.12, the planned card's day and month. */
export const dayDotMonth = (iso: string): string => {
  const { monthNumber, day } = parts(iso);
  return `${day}.${monthNumber}`;
};

/** 0.1234 → 12.3% */
export const percentText = (fraction: number | null, decimals = 1): string =>
  fraction === null ? BLANK : `${(fraction * 100).toFixed(decimals)}%`;

/** Weight loss is always shown to 2 decimals: 12.36%. */
export const lossText = (fraction: number | null): string =>
  fraction === null ? BLANK : `${(fraction * 100).toFixed(2)}%`;

/** A finished roast with no roasted weight was never weighed; a draft may still be. */
export const weightLossText = (chargeGrams: number | null, roastedGrams: number | null, draft: boolean): string =>
  roastedGrams === null && !draft ? "Not weighed" : lossText(weightLossFraction(chargeGrams, roastedGrams));

/** The sum under a weight loss: (1000 − 876.4) ÷ 1000 = 12.36% */
export const lossWorking = (greenGrams: number, roastedGrams: number): string =>
  `(${greenGrams} − ${roastedGrams}) ÷ ${greenGrams} = ${lossText((greenGrams - roastedGrams) / greenGrams)}`;

/** Under the green weight: "0.85 kg", or the shortfall. Null when the lot's stock is not tracked. */
export const stockAfterText = (stockGrams: number | null, greenGrams: number): string | null => {
  if (stockGrams === null) return null;
  const left = stockGrams - greenGrams;
  return left < 0 ? `not enough stock (${kgText(Math.max(0, stockGrams))} kg left)` : `${(left / 1000).toFixed(2)} kg`;
};

/** 5000 → 5.0 */
export const kgText = (grams: number): string => (grams / 1000).toFixed(1);

/** 85 → 85.00 */
export const scoreText = (score: number | null): string => (score === null ? BLANK : score.toFixed(2));

const ROAST_LEVEL_TEXT = { ULTRA_LIGHT: "Ultra light", LIGHT: "Light", MEDIUM: "Medium", MEDIUM_DARK: "Medium dark", DARK: "Dark", TOO_DARK: "Too dark" } as const;

/** The roast level a cupping gave, as the cupping form names it. */
export const roastLevelText = (level: keyof typeof ROAST_LEVEL_TEXT | null): string => (level === null ? BLANK : ROAST_LEVEL_TEXT[level]);

export const clockText = (seconds: number | null): string => (seconds === null ? BLANK : formatClock(seconds));

export const gramsText = (grams: number | null): string => (grams === null ? BLANK : `${grams} g`);

export const celsiusText = (celsius: number | null): string => (celsius === null ? BLANK : `${celsius} °C`);

/** Ground minus whole-bean Agtron spread. Null until both readings exist. */
export const agtronDeltaText = (colour: { bean: number | null; ground: number | null }): string | null => {
  if (colour.bean === null || colour.ground === null) return null;
  const delta = Number((colour.ground - colour.bean).toFixed(2));
  return delta < 0 ? `Δ −${Math.abs(delta)}` : `Δ ${delta}`;
};

/** A lot's display title: its name. */
export const lotTitle = (lot: { name: string }): string => lot.name.trim();

const isRealDay = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const iso = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** "02 Dec 2026", "2 december 2026" or "2026-12-02". Undefined when it is not a day. */
export const parseDay = (text: string): string | null | undefined => {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const [year, month, day] = isoMatch.slice(1).map(Number) as [number, number, number];
    return isRealDay(year, month, day) ? iso(year, month, day) : undefined;
  }
  const named = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})$/i.exec(trimmed);
  if (!named) return undefined;
  const month = MONTHS.findIndex((m) => m.toLowerCase() === named[2]!.toLowerCase()) + 1;
  const day = Number(named[1]);
  const year = Number(named[3]);
  return month > 0 && isRealDay(year, month, day) ? iso(year, month, day) : undefined;
};

