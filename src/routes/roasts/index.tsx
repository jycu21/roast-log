import { createFileRoute } from "@tanstack/react-router";
import { FirstRoastPane } from "../../features/roasts/components/roast-details/first-roast-pane";

/**
 * Desktop shows the newest roast in the pane rather than an empty column, which
 * is the design's `sel` falling back to `rows[0]`. On mobile there is no pane
 * until a row is tapped, so this renders nothing there.
 */
export const Route = createFileRoute("/roasts/")({
  component: () => (
    <div className="hidden lg:block">
      <FirstRoastPane />
    </div>
  ),
});
