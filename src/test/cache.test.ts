import { describe, expect, it } from "vitest";
import { createCache } from "../shared/apollo/cache";
import { RoastListQuery } from "../features/roasts/graphql/roasts.graphql";
import { queryRoasts, resetDb } from "./db";

/**
 * The `keyArgs` test §3 asks for by name:
 *
 *   "load list A, load filtered list B, paginate both, return to A, confirm A
 *    was not polluted."
 *
 * Without `keyArgs: ['filter','sort']`, "all roasts" and "washed only" write
 * into the same cache entry and contaminate each other — the single biggest
 * source of "why is my table duplicating rows". This is cheap to verify now and
 * miserable to debug later.
 *
 * Lives in src/test rather than beside cache.ts because it needs a feature's
 * query document, and shared/ must not import upward (§2).
 */

const listVars = (filter?: Record<string, unknown>, after?: string) => ({
  filter: filter ?? undefined,
  sort: undefined,
  first: 5,
  after,
});

function page(filter: Record<string, unknown> | undefined, after?: string) {
  return queryRoasts({
    filter: filter as never,
    first: 5,
    after: after ?? null,
  });
}

describe("roast list cache policy", () => {
  it("keeps filtered and unfiltered lists in separate entries", () => {
    resetDb();
    const cache = createCache();

    const unfiltered = page(undefined);
    cache.writeQuery({
      query: RoastListQuery,
      variables: listVars(),
      data: { roasts: unfiltered },
    });

    const washedFilter = { lotSlugs: ["kenya-kiambu-aa"] };
    const washed = page(washedFilter);
    cache.writeQuery({
      query: RoastListQuery,
      variables: listVars(washedFilter),
      data: { roasts: washed },
    });

    const readA = cache.readQuery({
      query: RoastListQuery,
      variables: listVars(),
    });
    const readB = cache.readQuery({
      query: RoastListQuery,
      variables: listVars(washedFilter),
    });

    expect(readA?.roasts.totalCount).toBe(14);
    expect(readA?.roasts.edges).toHaveLength(5);
    expect(readB?.roasts.totalCount).toBe(3);
    expect(readB?.roasts.edges).toHaveLength(3);

    // The filtered write must not have replaced list A's rows.
    expect(readA?.roasts.edges.map((e) => e.node.id)).toEqual(
      unfiltered.edges.map((e) => e.node.id),
    );
  });

  it("appends pages instead of replacing them, and never repeats a node", () => {
    resetDb();
    const cache = createCache();

    const first = page(undefined);
    cache.writeQuery({
      query: RoastListQuery,
      variables: listVars(),
      data: { roasts: first },
    });

    const second = page(undefined, first.pageInfo.endCursor ?? undefined);
    cache.writeQuery({
      query: RoastListQuery,
      variables: listVars(undefined, first.pageInfo.endCursor ?? undefined),
      data: { roasts: second },
    });

    const read = cache.readQuery({
      query: RoastListQuery,
      variables: listVars(),
    });

    const ids = read?.roasts.edges.map((edge) => edge.node.id) ?? [];
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
  });

  it("drops a duplicate node the server hands back mid-pagination", () => {
    resetDb();
    const cache = createCache();

    const first = page(undefined);
    cache.writeQuery({
      query: RoastListQuery,
      variables: listVars(),
      data: { roasts: first },
    });

    // A roast logged while page 2 was in flight shifts every offset behind it,
    // so page 2 comes back holding a row page 1 already had.
    const overlapping = page(undefined, first.pageInfo.endCursor ?? undefined);
    const lastOfFirst = first.edges.at(-1);
    expect(lastOfFirst).toBeDefined();

    cache.writeQuery({
      query: RoastListQuery,
      variables: listVars(undefined, first.pageInfo.endCursor ?? undefined),
      data: {
        roasts: {
          ...overlapping,
          edges: [lastOfFirst!, ...overlapping.edges],
        },
      },
    });

    const ids =
      cache
        .readQuery({ query: RoastListQuery, variables: listVars() })
        ?.roasts.edges.map((edge) => edge.node.id) ?? [];

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id === lastOfFirst!.node.id)).toHaveLength(1);
  });

  it("replaces rather than appends when a first page is refetched", () => {
    resetDb();
    const cache = createCache();
    const first = page(undefined);

    for (let i = 0; i < 3; i += 1) {
      cache.writeQuery({
        query: RoastListQuery,
        variables: listVars(),
        data: { roasts: first },
      });
    }

    const read = cache.readQuery({
      query: RoastListQuery,
      variables: listVars(),
    });
    // Three identical refetches must leave five rows, not fifteen.
    expect(read?.roasts.edges).toHaveLength(5);
  });

  it("stores a cupping score inside its roast, with no identity of its own", () => {
    resetDb();
    const cache = createCache();
    cache.writeQuery({
      query: RoastListQuery,
      variables: listVars(),
      data: { roasts: page(undefined) },
    });

    const keys = Object.keys(cache.extract());
    expect(keys.some((key) => key.startsWith("Roast:"))).toBe(true);
    expect(keys.some((key) => key.startsWith("CuppingScore"))).toBe(false);
  });
});
