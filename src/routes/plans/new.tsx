import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PlanPage, planForNewestLot, planResource } from "../../features/plans/components/plan-page";
import { preload } from "../../shared/lib/use-resource";

export const Route = createFileRoute("/plans/new")({
  validateSearch: z.object({
    /** Missing when Plan a roast is pressed in the sidebar; the loader picks the newest lot. */
    lotId: z.string().optional(),
    grams: z.coerce.number().positive().optional(),
    roasterId: z.string().optional(),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps: { lotId, ...rest } }) =>
    lotId === undefined ? planForNewestLot(rest) : preload(planResource({ kind: "new", lotId, ...rest })),
  component: function NewPlanRoute() {
    const { lotId, ...rest } = Route.useSearch();
    return lotId === undefined ? null : <PlanPage target={{ kind: "new", lotId, ...rest }} />;
  },
});
