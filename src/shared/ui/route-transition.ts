type Place = { pathname: string; state?: { __TSR_index?: number } };

type LocationChangeInfo = {
  fromLocation?: Place;
  toLocation: Place;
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

    return [wentBack(fromLocation, toLocation) ? "route-back" : "route-forward"];
  },
};

/**
 * Back means the browser stepped to an earlier history entry: the Back button,
 * a swipe, or history.back(). Every link and redirect goes forward, so the same
 * move always animates the same way.
 */
const wentBack = (from: Place, to: Place): boolean => {
  const was = from.state?.__TSR_index;
  const now = to.state?.__TSR_index;
  return was !== undefined && now !== undefined && now < was;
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
