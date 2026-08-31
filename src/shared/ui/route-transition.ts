type LocationChangeInfo = {
  fromLocation?: { pathname: string };
  toLocation: { pathname: string };
  pathChanged: boolean;
};

/**
 * Motion metadata for routed pages.
 *
 * TanStack Router passes these names to the browser's same-document View
 * Transition API. CSS owns the actual 120 ms out / 200 ms in movement. When
 * the API is unavailable the router changes routes normally, so navigation is
 * never held behind an animation or a loading curtain.
 */
export const routeViewTransition = {
  types: ({ fromLocation, toLocation, pathChanged }: LocationChangeInfo) => {
    if (!pathChanged || !fromLocation) return false;

    const from = fromLocation.pathname;
    const to = toLocation.pathname;

    // In the wide Roast Log the URL identifies the selected row, but the page
    // itself does not leave. Local panel motion handles that replacement. On a
    // phone the same URL opens a full-width record and therefore is a page
    // transition.
    if (
      isRoastLedgerSelection(from, to) &&
      typeof window !== "undefined" &&
      window.matchMedia?.("(min-width: 640px)").matches
    )
      return false;

    return [routePosition(to) < routePosition(from) ? "route-back" : "route-forward"];
  },
};

const ROOT_ORDER: Record<string, number> = {
  "": 0,
  "green-lots": 1,
  roasts: 2,
  roasters: 3,
};

/**
 * A small semantic position, rather than a copy of browser history.
 *
 * It lets detail → collection and later sidebar section → earlier section use
 * the back movement even when navigation came from a link rather than the
 * browser Back button. Nested work (plan, review, run sheet) is always further
 * forward than the collection that opened it.
 */
const routePosition = (pathname: string): number => {
  const segments = pathname.split("/").filter(Boolean);
  const root = ROOT_ORDER[segments[0] ?? ""] ?? 4;
  return root * 100 + Math.max(segments.length - 1, 0) * 10;
};

const ledgerPath = (pathname: string): { kind: "list" | "roast"; id?: string } | null => {
  if (/^\/roasts\/?$/.test(pathname)) return { kind: "list" };
  const selected = /^\/roasts\/([^/]+)\/?$/.exec(pathname);
  if (!selected || selected[1] === "plan") return null;
  return { kind: "roast", id: selected[1] };
};

const isRoastLedgerSelection = (from: string, to: string): boolean => {
  const previous = ledgerPath(from);
  const next = ledgerPath(to);
  if (!previous || !next) return false;
  return previous.kind !== next.kind || previous.id !== next.id;
};
