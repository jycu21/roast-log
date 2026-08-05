import { Outlet, createFileRoute } from "@tanstack/react-router";
import { RoastTable } from "../../features/roasts/components/roast-table/roast-table";
import { roastSearchSchema } from "../../features/roasts/schemas/roast-search";

/**
 * The search schema lives on the PARENT route, not on index (§4).
 *
 * Child routes inherit a parent's search params, so filters stay valid and
 * active while a roast is selected. Defining the schema on `index.tsx` would
 * drop every filter the moment the pane changed.
 *
 * Layout is the design's: table on the left, a 460px selected-roast pane on the
 * right, an ink rule between them. The pane is a child route, so a roast still
 * has its own URL — deep-linkable, back-button dismissable, refresh-proof —
 * without being an overlay that hides the log you are reading it against.
 */
export const Route = createFileRoute("/roasts")({
  validateSearch: roastSearchSchema,
  component: RoastsLayout,
});

function RoastsLayout() {
  // The pane is handed to the table as a slot rather than rendered beside it:
  // the design's two-column split starts at the table header row, not at the
  // top of the page.
  return <RoastTable pane={<Outlet />} />;
}
