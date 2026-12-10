import { createFileRoute } from "@tanstack/react-router";
import { LatestLot, openLatestLot } from "../../features/green-lots/components/latest-lot";

/** There is no list of lots: Green lots opens the newest one. */
export const Route = createFileRoute("/green-lots/")({
  loader: openLatestLot,
  component: LatestLot,
});
