import { createFileRoute } from "@tanstack/react-router";
import { RoastersPage } from "../../features/roasters/components/roasters-page";

export const Route = createFileRoute("/roasters/")({
  component: RoastersPage,
});
