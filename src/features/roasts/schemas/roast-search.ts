import { z } from "zod";

/**
 * The roast log's URL contract — scaffold §4.
 *
 * Every multi-select param is a `string` holding comma-joined slugs, parsed at
 * the point of use with `parseList`. See filter-tokens.ts for why they are not
 * `string[]`.
 *
 * Every field is `.catch(undefined)`, so a hand-edited or stale URL degrades to
 * "that filter is off" instead of throwing a route error. A malformed link
 * someone pasted into Slack should still open the log.
 *
 * `sort` and `dir` are optional with NO default: "sorted by nothing" has to be
 * expressible or the third click of the sort cycle has nowhere to land.
 */
export const ROAST_SORT_FIELDS = [
  "roastDate",
  "bean",
  "dtr",
  "weightLoss",
  "score",
] as const;

export type RoastSortField = (typeof ROAST_SORT_FIELDS)[number];

export const roastSearchSchema = z.object({
  q: z.string().optional().catch(undefined),
  bean: z.string().optional().catch(undefined),
  roaster: z.string().optional().catch(undefined),
  process: z.string().optional().catch(undefined),
  origin: z.string().optional().catch(undefined),
  size: z.string().optional().catch(undefined),
  status: z.string().optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  sort: z.enum(ROAST_SORT_FIELDS).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
});

export type RoastSearch = z.infer<typeof roastSearchSchema>;
