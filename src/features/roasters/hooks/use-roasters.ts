import { useMutation, useQuery } from "@apollo/client/react";
import {
  CreateRoasterMutation,
  DeleteRoasterMutation,
  RoasterListQuery,
  UpdateRoasterMutation,
} from "../graphql/roasters.graphql";

/**
 * Roasters data access.
 *
 * Cache handling, in order of how much work each needs:
 *
 *   update — nothing. Roaster is keyed by id, the payload returns the whole
 *            entity, so the normalised store patches itself.
 *   create — the new roaster is a new entity, but no existing query result
 *            mentions it. The list field has to be appended to by hand.
 *   delete — evict the entity AND drop the dangling reference from the list.
 *            `gc()` alone would leave a null hole in `roasters`.
 */
export function useRoasters() {
  return useQuery(RoasterListQuery);
}

export function useCreateRoaster() {
  return useMutation(CreateRoasterMutation, {
    update(cache, { data }) {
      const created = data?.createRoaster.roaster;
      if (!created) return;

      cache.updateQuery({ query: RoasterListQuery }, (existing) =>
        existing
          ? { ...existing, roasters: [...existing.roasters, created] }
          : existing,
      );
    },
  });
}

export function useUpdateRoaster() {
  return useMutation(UpdateRoasterMutation);
}

export function useDeleteRoaster() {
  return useMutation(DeleteRoasterMutation, {
    update(cache, { data }) {
      const deletedId = data?.deleteRoaster.deletedRoasterId;
      if (!deletedId) return;

      cache.updateQuery({ query: RoasterListQuery }, (existing) =>
        existing
          ? {
              ...existing,
              roasters: existing.roasters.filter((r) => r.id !== deletedId),
            }
          : existing,
      );

      cache.evict({ id: cache.identify({ __typename: "Roaster", id: deletedId }) });
      cache.gc();
    },
  });
}
