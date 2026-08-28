import { formatClock, parseClock } from "./duration";
import { maskClockInput } from "./clock-mask";

/**
 * Target ranges — the editable bounds in a roast plan's phase-targets table.
 *
 * Held as the strings the user typed rather than as numbers, because the table
 * edits them as text and round-tripping through seconds would quietly reformat
 * the input ("5:0" becoming "5:00" mid-keystroke). Parsing happens only where a
 * comparison needs a number.
 *
 * Two flavours share this shape: clock ranges (drying, Maillard, development)
 * and plain numeric ranges (charge °C, ΔBT °C). The parse helpers are separate
 * so a clock value can never be silently read as a number.
 */

/** The en dash the design joins bounds with. Not a hyphen. */
export const RANGE_SEPARATOR = "–";

export interface TargetRange {
  low: string;
  high: string;
}

export const formatRange = (range: TargetRange): string =>
  `${range.low}${RANGE_SEPARATOR}${range.high}`;

export const toRange = (bounds: readonly [string, string]): TargetRange => ({
  low: bounds[0],
  high: bounds[1],
});

/**
 * Split a display range back into bounds. Accepts en dash, em dash, minus and
 * hyphen because all four turn up in hand-typed input.
 */
export function parseRange(display: string): TargetRange | undefined {
  const parts = display
    .split(/[–—−-]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const [low, high] = parts;
  if (low === undefined) return undefined;
  return { low, high: high ?? low };
}

/** Both bounds as seconds. Undefined if either is not m:ss. */
export function rangeSeconds(
  range: TargetRange,
): readonly [number, number] | undefined {
  const low = parseClock(range.low);
  const high = parseClock(range.high);
  if (low === undefined || high === undefined) return undefined;
  return [low, high];
}

/** Both bounds as plain numbers — charge °C and ΔBT °C. */
export function rangeNumbers(
  range: TargetRange,
): readonly [number, number] | undefined {
  const low = Number(range.low);
  const high = Number(range.high);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return undefined;
  return [low, high];
}

/**
 * The midpoint of a clock range, in seconds. The drying delta is measured
 * against this rather than against either bound — a roast that lands anywhere
 * inside the window should read as close to zero, not as "early".
 */
export function rangeMidSeconds(range: TargetRange): number | undefined {
  const seconds = rangeSeconds(range);
  if (!seconds) return undefined;
  return (seconds[0] + seconds[1]) / 2;
}

/** Is `seconds` inside the range, inclusive? */
export function withinRange(range: TargetRange, seconds: number): boolean {
  const bounds = rangeSeconds(range);
  return bounds !== undefined && seconds >= bounds[0] && seconds <= bounds[1];
}

/** Is `value` inside a numeric range, inclusive? */
export function withinNumericRange(range: TargetRange, value: number): boolean {
  const bounds = rangeNumbers(range);
  return bounds !== undefined && value >= bounds[0] && value <= bounds[1];
}

/**
 * Add two clock ranges bound-for-bound.
 *
 * This is how the projected first crack target is produced: drying + Maillard.
 * It is derived on every read and never stored, so editing either phase moves
 * the FC window with it.
 */
export function addClockRanges(
  a: TargetRange,
  b: TargetRange,
): TargetRange | undefined {
  const left = rangeSeconds(a);
  const right = rangeSeconds(b);
  if (!left || !right) return undefined;
  return {
    low: formatClock(left[0] + right[0]),
    high: formatClock(left[1] + right[1]),
  };
}

/** "+38" / "−12" — the signed form the strip prints, with a real minus sign. */
export const formatSigned = (value: number): string =>
  `${value >= 0 ? "+" : "−"}${Math.abs(value)}`;

/**
 * Tidy a hand-typed range when the user leaves the field.
 *
 * ON BLUR, NOT ON EVERY KEYSTROKE — and that is the whole point. `docs/HANDOFF.md`
 * §6 records what live-formatting a range costs: an input backed by parsed
 * bounds turned "3" into "3–3" before the second character landed, because
 * every keystroke re-derived a two-ended value from a half-typed one. A single
 * time field can be masked safely because it has one value and one caret; a
 * range has two of each, separated by a character the user did not type.
 *
 * So the bounds are left completely alone while typing, and normalised once the
 * field is done: a hyphen becomes the design's en dash, whitespace goes, and a
 * clock range gets each bound masked the way a single time field would be.
 *
 *     "515-535"    → "5:15–5:35"     (clock)
 *     " 212 - 214" → "212–214"       (numeric)
 *     "6"          → "6"             a lone bound stays lone
 */
export function normaliseRangeText(
  display: string,
  kind: "clock" | "number",
): string {
  const trimmed = display.trim();
  if (trimmed === "") return "";

  const parts = trimmed
    .split(/[–—−-]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return "";

  const tidy = (bound: string): string =>
    kind === "clock" ? (maskClockInput(bound) || bound) : bound;

  const [low, high] = parts;
  if (low === undefined) return "";
  // A single bound stays single. Expanding it to "5:15–5:15" is the very
  // reformat this function exists to avoid, just deferred to blur.
  if (high === undefined) return tidy(low);
  return `${tidy(low)}${RANGE_SEPARATOR}${tidy(high)}`;
}
