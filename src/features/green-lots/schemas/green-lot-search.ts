import { z } from "zod";

/**
 * The green lots tab's URL contract. Same rules as the roast log (§4): sort and
 * dir are optional with no default, so "back to the tab default" is expressible
 * as their absence.
 */
export const GREEN_LOT_SORT_FIELDS = [
  "name",
  "origin",
  "process",
  "roasts",
  "scored",
  "spread",
  "avg",
] as const;

export type GreenLotSortParam = (typeof GREEN_LOT_SORT_FIELDS)[number];

export const greenLotSearchSchema = z.object({
  sort: z.enum(GREEN_LOT_SORT_FIELDS).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
});

export type GreenLotSearch = z.infer<typeof greenLotSearchSchema>;
