import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * The todo board used to be its own tab. The redesign folds it into Home, and
 * this stays so that a bookmark or a pasted link from before the move still
 * lands somewhere correct.
 */
export const Route = createFileRoute("/worklist")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
