import { Outlet, createFileRoute, useParams } from "@tanstack/react-router";
import { RoastTable } from "../../features/roasts/components/roast-table/roast-table";
import { roastSearchSchema } from "../../features/roasts/schemas/roast-search";

/**
 * The search schema lives on the PARENT route, not on index (§4).
 *
 * Child routes inherit a parent's search params, so filters stay valid and
 * active while a roast is open. Defining the schema on `index.tsx` would drop
 * every filter the moment you opened a roast.
 *
 * The ledger and a roast are two screens, not two columns. The redesign gives
 * the log the full width — eleven columns do not fit beside a detail pane — so
 * a selected roast REPLACES the table rather than sitting next to it. The
 * filters are still in the URL, which is what makes coming back land on the
 * same view you left.
 */
export const Route = createFileRoute("/roasts")({
  validateSearch: roastSearchSchema,
  component: RoastsLayout,
});

function RoastsLayout() {
  // `strict: false` because /roasts itself has no roastId. Deliberately not
  // `useChildMatches`: the index route is a child match too, so that would
  // report a selection on the bare ledger URL and the table would never draw.
  const { roastId } = useParams({ strict: false });
  return roastId ? <Outlet /> : <RoastTable />;
}
