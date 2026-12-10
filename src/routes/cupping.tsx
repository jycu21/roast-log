import { createFileRoute } from "@tanstack/react-router";
import { LatestUncupped } from "../features/cupping/components/latest-uncupped";

export const Route = createFileRoute("/cupping")({
  component: LatestUncupped,
});
