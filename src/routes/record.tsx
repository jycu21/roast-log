import { createFileRoute } from "@tanstack/react-router";
import { preload } from "../shared/lib/use-resource";
import { QuickRecordPage, quickRecordResource } from "../features/pending/components/quick-record-page";

export const Route = createFileRoute("/record")({
  validateSearch: (search: Record<string, unknown>): { lotId?: string } =>
    typeof search.lotId === "string" && search.lotId !== "" ? { lotId: search.lotId } : {},
  loader: () => preload(quickRecordResource),
  component: function QuickRecordRoute() {
    const { lotId } = Route.useSearch();
    return <QuickRecordPage lotId={lotId} />;
  },
});
