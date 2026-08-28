import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { RoastRunSheet } from "../../features/roasts/components/run-sheet/roast-run-sheet";

/**
 * The run sheet, on its own URL.
 *
 * A route rather than local state (§5) for a reason specific to this screen:
 * it is read at the machine, over ten minutes, on a phone that will be put
 * down and picked up. Local state loses it to a refresh or a back gesture, and
 * losing it mid-roast is the one failure that matters here. Being a URL also
 * means it can be opened directly on a second device.
 *
 * Dismissing returns to the roast, not the log — the sheet was opened from the
 * pane and the roast is what you were looking at.
 */
export const Route = createFileRoute("/roasts/$roastId/run-sheet")({
  component: RunSheetRoute,
});

function RunSheetRoute() {
  const { roastId } = Route.useParams();
  const navigate = useNavigate();

  return (
    <RoastRunSheet
      roastId={roastId}
      onDismiss={() =>
        void navigate({
          to: "/roasts/$roastId",
          params: { roastId },
          search: true,
          resetScroll: false,
        })
      }
      // Straight to the minimal post-drop capture. The edit form is where
      // roasted weight already lives, so finishing does not need a second
      // screen that writes the same field.
      onFinish={() =>
        void navigate({
          to: "/roasts/$roastId/edit",
          params: { roastId },
          search: true,
          resetScroll: false,
        })
      }
    />
  );
}
