import { createFileRoute } from "@tanstack/react-router";
import { preload } from "../shared/lib/use-resource";
import { ComparePage, compareResource } from "../features/compare/components/compare-page";

export const Route = createFileRoute("/compare")({
  validateSearch: (search: Record<string, unknown>): { roasts?: string } =>
    typeof search.roasts === "string" && search.roasts !== "" ? { roasts: search.roasts } : {},
  loader: () => preload(compareResource),
  component: function CompareRoute() {
    const { roasts } = Route.useSearch();
    return <ComparePage roastIds={roasts?.split(",").filter(Boolean)} />;
  },
});
