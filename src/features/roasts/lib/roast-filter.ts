import { parseList } from "../../../shared/filters/lib/filter-tokens";
import { fromStatusSlug } from "../../../entities/roast/status";
import type { RoastStatusValue } from "../../../entities/roast/status";
import type { RoastListRequest } from "../../../shared/api/contracts";
import type { RoastSearch, RoastSortField } from "../schemas/roast-search";

/**
 * URL search params → REST list request.
 *
 * The URL is the only owner of filter and sort state (§4); this is the one
 * place it gets translated. Nothing here reads or writes the URL — it takes the
 * validated search object and hands back variables.
 */

type RestFilter = NonNullable<RoastListRequest["filter"]>;
type RestSort = NonNullable<RoastListRequest["sort"]>;

const SORT_FIELD_BY_PARAM: Record<RoastSortField, RestSort["field"]> = {
  roastDate: "ROAST_DATE",
  bean: "BEAN",
  dtr: "DTR",
  weightLoss: "WEIGHT_LOSS",
  score: "SCORE",
};

export function toRoastFilter(search: RoastSearch): RestFilter | undefined {
  const statuses = parseList(search.status)
    ?.map(fromStatusSlug)
    .filter((status): status is RoastStatusValue => status !== undefined);

  const batchSizes = parseList(search.size)
    ?.map(Number)
    .filter((size) => Number.isFinite(size));

  const filter: RestFilter = {
    query: search.q || undefined,
    status: statuses?.length ? statuses : undefined,
    lotSlugs: parseList(search.bean),
    processSlugs: parseList(search.process),
    roasterIds: parseList(search.roaster),
    origins: parseList(search.origin),
    batchSizeGrams: batchSizes?.length ? batchSizes : undefined,
    roastedFrom: search.from,
    roastedTo: search.to,
  };

  // An all-undefined filter must serialise as no filter at all, not as an
  // object of nulls — otherwise it is a different `keyArgs` value and gets its
  // own cache entry for what is really the unfiltered list.
  const active = Object.values(filter).some((value) => value !== undefined);
  return active ? filter : undefined;
}

/**
 * Absent params mean the tab default — newest first — which is applied by the
 * server, not written into the URL (§4). Returning undefined is what makes the
 * third click of the sort cycle expressible.
 */
export function toRoastSort(search: RoastSearch): RestSort | undefined {
  if (!search.sort) return undefined;
  return {
    field: SORT_FIELD_BY_PARAM[search.sort],
    direction: search.dir === "desc" ? "DESC" : "ASC",
  };
}

/** How many filters are on — the count shown on the filter button. */
export function activeFilterCount(search: RoastSearch): number {
  const lists = [
    search.bean,
    search.process,
    search.roaster,
    search.origin,
    search.size,
    search.status,
  ];
  const listTotal = lists.reduce(
    (sum, value) => sum + (parseList(value)?.length ?? 0),
    0,
  );
  const scalars = [search.q, search.from, search.to].filter(Boolean).length;
  return listTotal + scalars;
}
