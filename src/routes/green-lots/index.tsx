import { createFileRoute, redirect } from "@tanstack/react-router";

/** The lots list lives at /lots; old links land there. */
export const Route = createFileRoute("/green-lots/")({
  beforeLoad: () => {
    throw redirect({ to: "/lots", replace: true });
  },
});
