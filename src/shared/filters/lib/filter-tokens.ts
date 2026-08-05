/**
 * Search-param serialisation for multi-select filters — scaffold §4.
 *
 * Filters live in the URL as comma-joined slugs:
 *
 *     /roasts?bean=ethiopia-guji,kenya-kiambu&process=washed,natural
 *
 * NOT as arrays. TanStack Router JSON-encodes array search values, producing
 * `?bean=%5B%22a%22%2C%22b%22%5D`, and `z.preprocess`-ing a string into a
 * `string[]` only fixes the read path — `navigate({ search: { bean: ['a'] } })`
 * would still write JSON back out. Read as comma, written as JSON, broken
 * asymmetrically. So the search-param type stays `string` and every read and
 * write goes through the two functions below.
 *
 * Values are always slugs or IDs, never display names: a bean called
 * "Guji, Ethiopia" would take the comma format apart.
 */

/** "a,b,,a" → ["a","b"]. Empty or absent → undefined, never []. */
export function parseList(value?: string): string[] | undefined {
  if (!value) return undefined;
  const items = [...new Set(value.split(",").filter(Boolean))];
  return items.length > 0 ? items : undefined;
}

/**
 * ["b","a","a"] → "a,b". Empty → undefined, which removes the param entirely
 * rather than leaving `?bean=` behind.
 *
 * Sorted on write so `washed,natural` and `natural,washed` are the same URL —
 * which matches the design's alphabetical-everywhere decision. Drop the sort
 * only if selection order ever carries product meaning.
 */
export function serialiseList(values: string[]): string | undefined {
  const out = [...new Set(values)].filter(Boolean).sort();
  return out.length > 0 ? out.join(",") : undefined;
}

/** Add or remove one value, returning the new param string (or undefined). */
export function toggleInList(
  current: string | undefined,
  value: string,
): string | undefined {
  const values = parseList(current) ?? [];
  const next = values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
  return serialiseList(next);
}

export const listIncludes = (
  current: string | undefined,
  value: string,
): boolean => (parseList(current) ?? []).includes(value);

export const listCount = (current: string | undefined): number =>
  (parseList(current) ?? []).length;
