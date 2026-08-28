import {
  queryRoasts,
  queryWorkItems,
  queryAttention,
  type RoastFilterArgs,
  type RoastSortArgs,
} from "../db";

/**
 * What is LEFT of the roast mock's GraphQL surface.
 *
 * Roast detail and recording a cupping are REST — the durable store owns them,
 * and the cupping sheet writes the tasting, the sensory record and the
 * operator's approval in one request. The list resolver and the two board
 * queries survive because the Todo board has not been migrated yet.
 */
export const roastResolvers = {
  roasts: (args: {
    filter?: RoastFilterArgs | null;
    sort?: RoastSortArgs | null;
    first?: number | null;
    after?: string | null;
  }) => queryRoasts(args),

  workItems: () => queryWorkItems(),
  attention: () => queryAttention(),
};
