import { preload } from "../../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { lotResource, LotPage } from "../../../features/green-lots/components/lot-page";

export const Route = createFileRoute("/green-lots/$lotId/")({
  loader: ({ params }) => preload(lotResource(params.lotId)),
  component: function LotRoute() {
    const { lotId } = Route.useParams();
    return <LotPage lotId={lotId} />;
  },
});
