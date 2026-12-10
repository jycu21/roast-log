import { preload } from "../../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { recordResource, RecordPage } from "../../../features/plans/components/record-page";

export const Route = createFileRoute("/plans/$planId/record")({
  loader: ({ params }) => preload(recordResource({ kind: "plan", planId: params.planId })),
  component: function RecordPlanRoute() {
    const { planId } = Route.useParams();
    return <RecordPage target={{ kind: "plan", planId }} />;
  },
});
