import { preload } from "../../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { cuppingResource, CuppingPage } from "../../../features/cupping/components/cupping-page";

export const Route = createFileRoute("/roasts/$roastId/cupping")({
  loader: ({ params }) => preload(cuppingResource(params.roastId)),
  component: function CuppingRoute() {
    const { roastId } = Route.useParams();
    return <CuppingPage roastId={roastId} />;
  },
});
