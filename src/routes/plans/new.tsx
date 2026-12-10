import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PlanPage, planResource } from "../../features/plans/components/plan-page";
import { preload } from "../../shared/lib/use-resource";

export const Route = createFileRoute("/plans/new")({
  validateSearch: z.object({
    lotId: z.string(),
    grams: z.coerce.number().int().positive().optional(),
    roasterId: z.string().optional(),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => preload(planResource({ kind: "new", ...deps })),
  component: function NewPlanRoute() {
    const search = Route.useSearch();
    return <PlanPage target={{ kind: "new", ...search }} />;
  },
});
