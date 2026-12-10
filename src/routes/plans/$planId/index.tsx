import { preload } from "../../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { planResource, PlanPage } from "../../../features/plans/components/plan-page";

export const Route = createFileRoute("/plans/$planId/")({
  loader: ({ params }) => preload(planResource({ kind: "edit", planId: params.planId })),
  component: function PlanRoute() {
    const { planId } = Route.useParams();
    return <PlanPage target={{ kind: "edit", planId }} />;
  },
});
