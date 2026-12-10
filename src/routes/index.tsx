import { createFileRoute } from "@tanstack/react-router";
import { RoastLogPage } from "../features/log/components/roast-log-page";

export const Route = createFileRoute("/")({
  component: RoastLogPage,
});
