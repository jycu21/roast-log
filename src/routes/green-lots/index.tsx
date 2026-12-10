import { createFileRoute } from "@tanstack/react-router";
import { LatestLot } from "../../features/green-lots/components/latest-lot";

/** There is no list of lots: Green lots opens the newest one. */
export const Route = createFileRoute("/green-lots/")({
  component: LatestLot,
});
