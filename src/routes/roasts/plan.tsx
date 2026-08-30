import { z } from "zod";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PlanRoast } from "../../features/roasts/components/plan-roast/plan-roast";

/**
 * Plan a roast, on its own URL.
 *
 * A route rather than a step inside the quick-entry overlay, because planning
 * is deliberate work you arrive at from a coffee — `/roasts/plan?lot=…` is what
 * a lot's "Plan next roast" writes, and the coffee is then the page's context
 * rather than something to pick again.
 *
 * Quick entry keeps its own inline plan step. The two share the planner hook
 * and every panel below it, so they cannot disagree about what a plan rests on;
 * what differs is only how much room the screen has.
 */
export const Route = createFileRoute("/roasts/plan")({
  // `.catch(undefined)` so a stale or hand-edited link opens the planner with
  // no coffee chosen instead of throwing a route error.
  validateSearch: z.object({ lot: z.string().optional().catch(undefined) }),
  component: PlanRoastRoute,
});

function PlanRoastRoute() {
  const { lot } = Route.useSearch();
  const navigate = useNavigate();

  return (
    <PlanRoast
      {...(lot ? { lotId: lot } : {})}
      // Accepting writes the accepted-plan snapshot exactly as quick entry
      // always has, then hands over to the EXISTING run sheet. The boundary is
      // deliberate: new planning UX, working execution UX, until the run sheet
      // is migrated in its own slice.
      onDone={(roastId) =>
        void navigate({
          to: "/roasts/$roastId/run-sheet",
          params: { roastId },
        })
      }
    />
  );
}
