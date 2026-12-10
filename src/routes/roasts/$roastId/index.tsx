import { createFileRoute } from "@tanstack/react-router";
import { RoastPage } from "../../../features/roast/components/roast-page";

export const Route = createFileRoute("/roasts/$roastId/")({
  component: function RoastRoute() {
    const { roastId } = Route.useParams();
    return <RoastPage roastId={roastId} />;
  },
});
