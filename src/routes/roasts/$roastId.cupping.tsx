import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CuppingSheet } from "../../features/cupping/components/cupping-sheet";

/**
 * The cupping sheet, a child of the details modal. Dismissing it returns to the
 * roast rather than the table — the sheet was opened from the roast, and the
 * back button should land where the user came from.
 */
export const Route = createFileRoute("/roasts/$roastId/cupping")({
  component: CuppingRoute,
});

function CuppingRoute() {
  const { roastId } = Route.useParams();
  const navigate = useNavigate();

  return (
    <CuppingSheet
      roastId={roastId}
      onDismiss={() =>
        void navigate({
          to: "/roasts/$roastId",
          params: { roastId },
          search: true,
          // Opening and closing a modal must leave the log exactly where it
          // was; the router's default scroll reset fires after the modal
          // shell restores the position and undoes it.
          resetScroll: false,
        })
      }
    />
  );
}
