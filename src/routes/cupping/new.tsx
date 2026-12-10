import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { cuppingResource, CuppingPage } from "../../features/cupping/components/cupping-page";
import { preload } from "../../shared/lib/use-resource";

export const Route = createFileRoute("/cupping/new")({
  validateSearch: z.object({ roast: z.string() }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => preload(cuppingResource(deps.roast)),
  component: function CuppingRoute() {
    const { roast } = Route.useSearch();
    return <CuppingPage roastId={roast} />;
  },
});
