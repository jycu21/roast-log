/**
 * The roast log's binding of the shared three-state sort cycle (§4).
 *
 * The mechanism moved to shared/lib the moment the green lots table needed it
 * too — the promotion bar §8 sets. This module stays because §2 names it, and
 * because it is where the log's own sortable columns are declared.
 */
export {
  nextSortState,
  sortIndicator,
  type SortDirection,
  type SortState,
} from "../../../shared/lib/sort-cycle";

import type { RoastSortField } from "../schemas/roast-search";

/** Columns the roast log can sort on, in header order. */
export const SORTABLE_COLUMNS: { column: RoastSortField; label: string }[] = [
  { column: "roastDate", label: "Roasted" },
  { column: "bean", label: "Bean / lot" },
  { column: "dtr", label: "DTR" },
  { column: "score", label: "Cup" },
];
