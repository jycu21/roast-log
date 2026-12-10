import { preload } from "../../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { lotsResource, LotFormPage } from "../../features/green-lots/components/lot-form-page";

export const Route = createFileRoute("/green-lots/new")({
  loader: () => preload(lotsResource),
  component: () => <LotFormPage lot={null} />,
});
