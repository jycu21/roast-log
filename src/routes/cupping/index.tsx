import { createFileRoute } from "@tanstack/react-router";
import { CuppingListPage, cuppingListResource } from "../../features/cupping/components/cupping-list-page";
import { preload } from "../../shared/lib/use-resource";

export const Route = createFileRoute("/cupping/")({
  loader: () => preload(cuppingListResource),
  component: CuppingListPage,
});
