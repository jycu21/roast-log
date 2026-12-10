import { createFileRoute } from "@tanstack/react-router";
import { LotPage } from "../../../features/green-lots/components/lot-page";

export const Route = createFileRoute("/green-lots/$lotId/")({
  component: function LotRoute() {
    const { lotId } = Route.useParams();
    return <LotPage lotId={lotId} />;
  },
});
