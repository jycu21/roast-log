import { preload } from "../../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { editLotResource, EditLot } from "../../../features/green-lots/components/lot-form-page";

export const Route = createFileRoute("/green-lots/$lotId/edit")({
  loader: ({ params }) => preload(editLotResource(params.lotId)),
  component: function EditLotRoute() {
    const { lotId } = Route.useParams();
    return <EditLot lotId={lotId} />;
  },
});
