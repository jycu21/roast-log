import { useMutation } from "@apollo/client/react";
import type { Reference } from "@apollo/client";
import { LogRoastMutation } from "../graphql/roasts.graphql";

/**
 * Logging a roast — scaffold §7, the depth work.
 *
 * One mutation touches four surfaces at once:
 *
 *   Worklist    the "add details" item appears
 *   Roast log   a new row at the top
 *   Green lots  remaining weight on the consumed lot drops
 *   Roasters    last-used timestamp moves
 *
 * All four are handled through cache updates and an optimistic response — not
 * by refetching four queries. Green lot and roaster need no manual work: the
 * payload returns both entities in full and they are keyed by id, so the
 * normalised store patches itself. Only the two LISTS need touching, because a
 * list is not an entity and nothing in the payload tells Apollo where the new
 * roast belongs.
 *
 * The optimistic response is deliberately thin — a placeholder row with a
 * temporary id. Apollo discards the whole optimistic layer when the real
 * payload lands, so nothing here has to predict what the server will decide.
 * If the mutation fails, that layer is rolled back automatically and the table
 * returns to exactly its previous state.
 */
/**
 * Is this cache entry the unfiltered, unsorted roast list?
 *
 * `cache.modify` hands over a store field name, not the args that produced it,
 * and the encoding is an implementation detail — Apollo 4 writes `roasts:{}`
 * where earlier versions wrote `roasts({})`. Matching on the leftover text
 * after the field name tolerates all of them; matching one literal silently
 * stops working on an Apollo upgrade, and the symptom is a table that quietly
 * misses new rows.
 */
export function isUnfilteredList(storeFieldName: string): boolean {
  const rest = storeFieldName.slice("roasts".length).trim();
  return rest === "" || rest === ":{}" || rest === "({})" || rest === "{}";
}

export function useLogRoast() {
  return useMutation(LogRoastMutation, {
    update(cache, { data }) {
      const payload = data?.logRoast;
      if (!payload) return;

      const roastRef = cache.identify(payload.roast);
      if (!roastRef) return;

      cache.modify({
        fields: {
          roasts(existing: unknown, { storeFieldName, toReference, DELETE }) {
            // Cache entries are keyed by filter + sort (§3). A brand-new roast
            // provably belongs at the top of the UNFILTERED list; whether it
            // belongs in "washed only, sorted by score" is a question only the
            // server can answer. So: prepend to the unfiltered list, and drop
            // every filtered entry so it re-reads rather than silently showing
            // a stale or wrongly-ordered page.
            if (!isUnfilteredList(storeFieldName)) return DELETE;

            const connection = existing as
              | { edges?: { cursor: string; node: unknown }[]; totalCount?: number; unfilteredCount?: number }
              | undefined;
            if (!connection) return existing;

            return {
              ...connection,
              edges: [
                {
                  __typename: "RoastEdge",
                  cursor: payload.roast.id,
                  node: toReference(roastRef),
                },
                ...(connection.edges ?? []),
              ],
              totalCount: (connection.totalCount ?? 0) + 1,
              unfilteredCount: (connection.unfilteredCount ?? 0) + 1,
            };
          },

          // The badge on quick entry. Derived from what the server just
          // assigned rather than evicted, so reopening the form does not have
          // to wait on a round trip to know what the next batch will be. The
          // optimistic layer's batch is a placeholder and parses to NaN, which
          // leaves the existing value alone until the real payload lands.
          nextBatch(existing: unknown) {
            const assigned = Number(payload.roast.batch);
            return Number.isFinite(assigned)
              ? String(assigned + 1).padStart(2, "0")
              : existing;
          },

          workItems(existing: unknown, { toReference, readField }) {
            const items = (existing ?? []) as Reference[];

            const withoutRemoved = payload.removedWorkItemId
              ? items.filter(
                  (item) => readField("id", item) !== payload.removedWorkItemId,
                )
              : items;

            const created = payload.createdWorkItem;
            if (!created) return withoutRemoved;

            const createdRef = cache.identify(created);
            if (!createdRef) return withoutRemoved;

            // Guard against a double-apply: the optimistic layer and the real
            // payload can both run this modifier for the same item id.
            const already = withoutRemoved.some(
              (item) => readField("id", item) === created.id,
            );
            return already
              ? withoutRemoved
              : [...withoutRemoved, toReference(createdRef)];
          },
        },
      });
    },
  });
}
