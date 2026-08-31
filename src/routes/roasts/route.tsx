import { useEffect, useState } from "react";
import { Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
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

function RoastsLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const showWorkspace = useMediaQuery("(min-width: 640px)");
  const selected = /^\/roasts\/([^/]+)\/?$/.exec(pathname)?.[1] ?? null;
  if (/^\/roasts\/?$/.test(pathname)) return <RoastTable />;
  if (selected && showWorkspace) return <RoastTable selectedRoastId={selected} />;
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
