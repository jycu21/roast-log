import { createFileRoute } from "@tanstack/react-router";
import { PlanPage } from "../../../features/plans/components/plan-page";

export const Route = createFileRoute("/plans/$planId/")({
  component: function PlanRoute() {
    const { planId } = Route.useParams();
    return <PlanPage target={{ kind: "edit", planId }} />;
  },
});
