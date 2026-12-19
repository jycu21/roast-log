/**
 * The one REST routing table, shared by the Node and Worker composition roots.
 *
 * Order matters: the first match owns the path. `/api/roasts/:id/events` and
 * `/api/roasts/:id` are different owners, so the longer paths come first.
 */

export type RouteOwner =
  | "health"
  | "cupping"
  | "worklist"
  | "events"
  | "review"
  | "catalogue"
  | "lots"
  | "roasts"
  | "roasters"
  | "greenLots"
  | "roastBook";

/** Every owner except health, which each runtime answers itself. */
export type HandlerOwner = Exclude<RouteOwner, "health">;

const ROUTES: ReadonlyArray<readonly [RouteOwner, RegExp]> = [
  ["health", /^\/api\/health$/],
  ["cupping", /^\/api\/tasting-notes$/],
  ["cupping", /^\/api\/roasts\/[^/]+\/cupping$/],
  ["worklist", /^\/api\/worklist$/],
  ["events", /^\/api\/roasts\/[^/]+\/events(\/[^/]+)?$/],
  ["review", /^\/api\/roasts\/[^/]+\/(review(\/execution)?|colour|taste|source|attachments)$/],
  ["review", /^\/api\/attachments\/[^/]+\/content$/],
  ["review", /^\/api\/(work-items|comparisons|experiments)$/],
  ["review", /^\/api\/experiments\/[^/]+\/conclusion$/],
  ["catalogue", /^\/api\/machines(\/[^/]+(\/profiles)?)?$/],
  ["catalogue", /^\/api\/profiles\/[^/]+(\/calibrations)?$/],
  ["catalogue", /^\/api\/plans\/(resolve|starting-points)$/],
  ["lots", /^\/api\/lots(\/[^/]+)?$/],
  ["roasts", /^\/api\/roasts(\/[^/]+)?$/],
  ["greenLots", /^\/api\/green-lots(\/[^/]+)?$/],
  ["roasters", /^\/api\/roasters(\/[^/]+(\/controls|\/default-size|\/sizes\/\d+)?)?$/],
  ["roastBook", /^\/api\/(plans(\/[^/]+)?|roast-records(\/[^/]+(\/(cupping|next-roast|profile|profile-name|roasted-weight|link-steps))?)?|lot-profiles)$/],
];

export const routeOwner = (path: string): RouteOwner | null =>
  ROUTES.find(([, pattern]) => pattern.test(path))?.[0] ?? null;
