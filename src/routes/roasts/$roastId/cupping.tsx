import { createFileRoute } from "@tanstack/react-router";
import { CuppingPage } from "../../../features/cupping/components/cupping-page";

export const Route = createFileRoute("/roasts/$roastId/cupping")({
  component: function CuppingRoute() {
    const { roastId } = Route.useParams();
    return <CuppingPage roastId={roastId} />;
  },
});
