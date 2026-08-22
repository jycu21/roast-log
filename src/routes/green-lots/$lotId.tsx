import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { GreenLotSheet } from "../../features/green-lots/components/green-lot-sheet";

/** Row-click edit, rendered over the lots table. */
export const Route = createFileRoute("/green-lots/$lotId")({
  component: GreenLotEditRoute,
});

function GreenLotEditRoute() {
  const { lotId } = Route.useParams();
  const navigate = useNavigate();

  return (
    <GreenLotSheet
      lotId={lotId}
      onDismiss={() => void navigate({ to: "/green-lots", search: true, resetScroll: false })}
    />
  );
}
