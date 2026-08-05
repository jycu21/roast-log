import { InMemoryCache } from "@apollo/client";
import type { FieldMergeFunction, Reference } from "@apollo/client";

/**
 * Cache policy — scaffold §3 and §7.
 *
 * The two things that bite here, both set up before there is real data to
 * debug against:
 *
 *   1. `keyArgs` on the roast list. filter + sort define list IDENTITY, so
 *      "all roasts" and "washed only" must not write into the same cache
 *      entry. Cursor args are excluded — same list, more pages.
 *   2. A cursor-aware `merge` that appends rather than replaces, and that
 *      refuses to append a node id the list already holds.
 */

/** Shape we rely on. Deliberately loose — the cache stores references. */
interface Edge {
  __typename?: string;
  cursor?: string;
  node?: Reference | { __ref?: string };
}

interface Connection {
  __typename?: string;
  edges?: Edge[];
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
  totalCount?: number;
  unfilteredCount?: number;
}

const EMPTY: Connection = { edges: [] };

/**
 * Append `incoming.edges` to `existing.edges`, dropping any edge whose node is
 * already present.
 *
 * Duplicate protection is not paranoia: a roast logged while page 2 is in
 * flight shifts every offset behind it, and the server will happily hand back
 * a node the client already has. Without this the table grows a second copy of
 * the row — the single most common "why is my table duplicating rows".
 *
 * An absent `after` means a fresh first page, which REPLACES rather than
 * appends. Otherwise re-running the same query (a refetch, a cache-and-network
 * poll) doubles the list.
 */
const mergeRoastConnection: FieldMergeFunction<Connection, Connection> = (
  existing,
  incoming,
  { args, readField },
) => {
  const isFirstPage = !args?.["after"];
  const base = isFirstPage ? EMPTY : (existing ?? EMPTY);

  const merged: Edge[] = base.edges ? base.edges.slice() : [];

  const seen = new Set<string>();
  for (const edge of merged) {
    const id = edge.node ? readField<string>("id", edge.node) : undefined;
    if (id !== undefined) seen.add(id);
  }

  for (const edge of incoming.edges ?? []) {
    const id = edge.node ? readField<string>("id", edge.node) : undefined;
    if (id !== undefined) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    merged.push(edge);
  }

  // pageInfo and the counts always come from the newest response: the last
  // page fetched owns the cursor, and the server owns both totals.
  return { ...incoming, edges: merged };
};

export function createCache(): InMemoryCache {
  return new InMemoryCache({
    typePolicies: {
      Query: {
        fields: {
          roasts: {
            // filter + sort define list IDENTITY — different values are
            // different lists. first/after are excluded: same list, more pages.
            keyArgs: ["filter", "sort"],
            merge: mergeRoastConnection,
          },
          // Single-entity lookups: read straight out of the normalised cache
          // so a roast already fetched by the table renders its modal without
          // a round trip.
          roast: {
            read: (existing, { args, toReference }) =>
              existing ??
              (args?.["id"] === undefined
                ? undefined
                : toReference({ __typename: "Roast", id: args["id"] })),
          },
          greenLot: {
            read: (existing, { args, toReference }) =>
              existing ??
              (args?.["id"] === undefined
                ? undefined
                : toReference({ __typename: "GreenLot", id: args["id"] })),
          },
          roaster: {
            read: (existing, { args, toReference }) =>
              existing ??
              (args?.["id"] === undefined
                ? undefined
                : toReference({ __typename: "Roaster", id: args["id"] })),
          },
          // Sorted server-side, replaced wholesale. Without keyArgs: false
          // each sort would be a separate cache entry that never invalidates.
          greenLots: { keyArgs: false, merge: (_e, incoming) => incoming },
        },
      },

      Roast: { keyFields: ["id"] },
      GreenLot: { keyFields: ["id"] },
      Roaster: { keyFields: ["id"] },
      WorkItem: { keyFields: ["id"] },

      // Embedded value objects. No identity of their own, so they live inside
      // their parent and are not updatable in isolation — which is what we
      // want: a cupping score is only ever written with its roast.
      CuppingScore: { keyFields: false },
      GreenLotStats: { keyFields: false },
      PageInfo: { keyFields: false },
      FacetValue: { keyFields: false },
      RoastFilterFacets: { keyFields: false },
      ProcessOption: { keyFields: false },
    },
  });
}

export const cache = createCache();
