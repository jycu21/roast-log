import { createFileRoute } from "@tanstack/react-router";
import { EditLot } from "../../../features/green-lots/components/lot-form-page";

export const Route = createFileRoute("/green-lots/$lotId/edit")({
  component: function EditLotRoute() {
    const { lotId } = Route.useParams();
    return <EditLot lotId={lotId} />;
  },
});
