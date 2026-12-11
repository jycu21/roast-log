import { createFileRoute } from "@tanstack/react-router";
import { preload } from "../shared/lib/use-resource";
import { PendingPage, pendingResource } from "../features/pending/components/pending-page";

export const Route = createFileRoute("/pending")({
  loader: () => preload(pendingResource),
  component: PendingPage,
});
