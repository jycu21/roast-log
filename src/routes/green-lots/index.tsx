import { createFileRoute } from "@tanstack/react-router";
import { LotListPage, lotListResource } from "../../features/green-lots/components/lot-list-page";
import { preload } from "../../shared/lib/use-resource";

export const Route = createFileRoute("/green-lots/")({
  loader: () => preload(lotListResource),
  component: LotListPage,
});
