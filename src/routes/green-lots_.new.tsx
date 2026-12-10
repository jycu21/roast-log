import { createFileRoute } from "@tanstack/react-router";
import { LotFormPage } from "../features/green-lots/components/lot-form-page";

export const Route = createFileRoute("/green-lots_/new")({
  component: () => <LotFormPage lot={null} />,
});
