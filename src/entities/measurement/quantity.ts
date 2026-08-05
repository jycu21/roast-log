import { EMPTY } from "../../shared/lib/format";

/**
 * Weights and temperatures. Stored as raw numbers (grams, °C) and formatted
 * only for display — see §6: the frontend formats, it does not own values.
 */

/** 600 → "600 g". The design uses a space; the compact table variant does not. */
export const formatGrams = (grams: number): string => `${Math.round(grams)} g`;

/** 600 → "600g" — the roast table's size column, where space is tight. */
export const formatGramsCompact = (grams: number): string =>
  `${Math.round(grams)}g`;

/** 198 → "198°C". No space, matching the design. */
export const formatCelsius = (degrees: number): string =>
  `${Number.isInteger(degrees) ? degrees : degrees.toFixed(1)}°C`;

/**
 * Parse a user-typed weight. Accepts "600", "600g", "600 g".
 * Returns undefined rather than NaN so form validation reads cleanly.
 */
export function parseGrams(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)\s*g?$/i.exec(value.trim());
  if (!match?.[1]) return undefined;
  const grams = Number(match[1]);
  return Number.isFinite(grams) ? grams : undefined;
}

/** Parse a user-typed temperature. Accepts "198", "198C", "198°C". */
export function parseCelsius(value: string): number | undefined {
  const match = /^(-?\d+(?:\.\d+)?)\s*°?\s*c?$/i.exec(value.trim());
  if (!match?.[1]) return undefined;
  const degrees = Number(match[1]);
  return Number.isFinite(degrees) ? degrees : undefined;
}

export { EMPTY };
