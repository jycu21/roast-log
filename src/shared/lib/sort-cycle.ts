/**
 * The three-state column sort — scaffold §4.
 *
 * default → asc → desc → default.
 *
 * "Default" is the ABSENCE of `sort` and `dir`, not a sentinel value. Both
 * params are optional with no default: give either one a default and the third
 * click can no longer be expressed in the URL, so it silently does nothing.
 *
 * Per-tab defaults (the roast log opens newest-first, green lots by last
 * roasted) are applied in the query layer when the params are absent — never
 * written into the URL.
 *
 * Lives in shared/ rather than a feature because the roast log and the green
 * lots table both need it, which is exactly the bar §8 sets for promotion: a
 * second real use, not an anticipated one.
 */

export type SortDirection = "asc" | "desc";

export interface SortState<Field extends string> {
  sort?: Field | undefined;
  dir?: SortDirection | undefined;
}

/** What clicking `column` should produce, given where the sort is now. */
export function nextSortState<Field extends string>(
  current: SortState<Field>,
  column: Field,
): SortState<Field> {
  if (current.sort !== column) return { sort: column, dir: "asc" };
  if (current.dir === "asc") return { sort: column, dir: "desc" };
  return { sort: undefined, dir: undefined };
}

/** The arrow next to a column header; empty string when it is not the key. */
export function sortIndicator<Field extends string>(
  current: SortState<Field>,
  column: Field,
): string {
  if (current.sort !== column) return "";
  return current.dir === "desc" ? "↓" : "↑";
}
