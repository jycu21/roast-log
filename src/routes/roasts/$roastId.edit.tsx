import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { RoastEditForm } from "../../features/roasts/components/roast-details/roast-edit-form";

/**
 * Roast details form, a child of the selected roast. Dismissing returns to the
 * roast rather than the log — the form was opened from the pane.
 */
export const Route = createFileRoute("/roasts/$roastId/edit")({
  component: EditRoute,
});

function EditRoute() {
  const { roastId } = Route.useParams();
  const navigate = useNavigate();

  return (
    <RoastEditForm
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
