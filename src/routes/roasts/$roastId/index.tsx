import { preload } from "../../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { roastResource, RoastPage } from "../../../features/roast/components/roast-page";

export const Route = createFileRoute("/roasts/$roastId/")({
  loader: ({ params }) => preload(roastResource(params.roastId)),
  component: function RoastRoute() {
    const { roastId } = Route.useParams();
    return <RoastPage roastId={roastId} />;
  },
});
