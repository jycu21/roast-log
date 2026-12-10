import { preload } from "../../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { recordResource, RecordPage } from "../../../features/plans/components/record-page";

export const Route = createFileRoute("/roasts/$roastId/record")({
  loader: ({ params }) => preload(recordResource({ kind: "roast", roastId: params.roastId })),
  component: function RecordRoastRoute() {
    const { roastId } = Route.useParams();
    return <RecordPage target={{ kind: "roast", roastId }} />;
  },
});
