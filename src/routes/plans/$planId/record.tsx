import { createFileRoute, redirect } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";

/** Recording starts from quick record now; an old link to a plan's record page goes there, or to the roast it became. */
export const Route = createFileRoute("/plans/$planId/record")({
  loader: async ({ params }) => {
    const plan = await api.plan(params.planId);
    if (plan.roastId !== null) throw redirect({ to: "/roasts/$roastId/record", params: { roastId: plan.roastId }, replace: true });
    throw redirect({ to: "/record", search: { lotId: plan.lotId }, replace: true });
  },
});
