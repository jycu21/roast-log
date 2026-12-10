import { createFileRoute, redirect } from "@tanstack/react-router";

/** The cupping form moved to /cupping/new; old links land there. */
export const Route = createFileRoute("/roasts/$roastId/cupping")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/cupping/new", search: { roast: params.roastId }, replace: true });
  },
});
