import { createFileRoute } from "@tanstack/react-router";
import { preload } from "../shared/lib/use-resource";
import { ComparisonDataPage, comparisonDataResource } from "../features/log/components/comparison-data-page";

export const Route = createFileRoute("/comparison-data")({
  loader: () => preload(comparisonDataResource),
  component: ComparisonDataPage,
});
