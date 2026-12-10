import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PlanPage } from "../../features/plans/components/plan-page";

export const Route = createFileRoute("/plans/new")({
  validateSearch: z.object({
    lotId: z.string(),
    grams: z.coerce.number().int().positive().optional(),
    roasterId: z.string().optional(),
  }),
  component: function NewPlanRoute() {
    const search = Route.useSearch();
    return <PlanPage target={{ kind: "new", ...search }} />;
  },
});
