import { useEffect, useState } from "react";
import { Outlet, createFileRoute, useChildMatches } from "@tanstack/react-router";
import { RoastTable } from "../../features/roasts/components/roast-table/roast-table";
import { roastSearchSchema } from "../../features/roasts/schemas/roast-search";

/**
 * The search schema lives on the PARENT route, not on index (§4).
 *
 * Child routes inherit a parent's search params, so filters stay valid and
 * active while a roast is open. Defining the schema on `index.tsx` would drop
 * every filter the moment you opened a roast.
 *
 * Search state belongs to the ledger even while its selected-roast panel is
 * open. Keeping it here lets a roaster inspect several batches without losing
 * their filters or sort order.
 */
export const Route = createFileRoute("/roasts")({
  validateSearch: roastSearchSchema,
  component: RoastsLayout,
});

/**
 * What this layout shows is decided by the child route that MATCHED, never by
 * reading the router's current pathname.
 *
 * The distinction is the whole reason this reads matches: `state.location`
 * turns into the destination as soon as a navigation starts, which is before
 * the browser takes its outgoing view-transition snapshot. A layout that
 * branched on the pathname therefore unmounted the ledger one frame early and
 * the page animated out of an empty `main` — the ledger vanished in a hard cut
 * instead of sliding away. Child matches change when the new route commits,
 * which is inside the transition, so both snapshots hold a real page.
 */
function RoastsLayout() {
  const showWorkspace = useMediaQuery("(min-width: 640px)");
  const children = useChildMatches();

  // A deeper match — the cupping sheet, run sheet or edit form — is its own
  // screen, so only a lone leaf can be the ledger or its side-by-side panel.
  const leaf = children.length === 1 ? children[0] : undefined;

  if (leaf?.routeId === "/roasts/") return <RoastTable />;
  if (leaf?.routeId === "/roasts/$roastId" && showWorkspace)
    return <RoastTable selectedRoastId={leaf.params.roastId} />;
  return <Outlet />;
}

/**
 * Render one responsive surface, rather than mounting a hidden duplicate.
 * Besides avoiding duplicate network reads, this matters for accessibility:
 * CSS-hidden detail pages must not remain in the test or screen-reader tree.
 */
function useMediaQuery(query: string) {
  const read = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false;
  const [matches, setMatches] = useState(read);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);

  return matches;
}
