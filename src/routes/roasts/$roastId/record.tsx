import { preload } from "../../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { recordResource, RecordPage } from "../../../features/plans/components/record-page";

export const Route = createFileRoute("/roasts/$roastId/record")({
  validateSearch: (search: Record<string, unknown>): { pending?: boolean } =>
    search.pending === true || search.pending === "true" ? { pending: true } : {},
  loader: ({ params }) => preload(recordResource(params.roastId)),
  component: function RecordRoastRoute() {
    const { roastId } = Route.useParams();
    const { pending } = Route.useSearch();
    return <RecordPage roastId={roastId} pending={pending === true} />;
  },
});
