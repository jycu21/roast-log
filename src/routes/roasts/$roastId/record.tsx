import { createFileRoute } from "@tanstack/react-router";
import { RecordPage } from "../../../features/plans/components/record-page";

export const Route = createFileRoute("/roasts/$roastId/record")({
  component: function RecordRoastRoute() {
    const { roastId } = Route.useParams();
    return <RecordPage target={{ kind: "roast", roastId }} />;
  },
});
