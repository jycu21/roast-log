import { createFileRoute } from "@tanstack/react-router";
import { LatestUncupped, openLatestUncupped } from "../features/cupping/components/latest-uncupped";

export const Route = createFileRoute("/cupping")({
  loader: openLatestUncupped,
  component: LatestUncupped,
});
