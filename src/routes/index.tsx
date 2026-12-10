import { preload } from "../shared/lib/use-resource";
import { createFileRoute } from "@tanstack/react-router";
import { roastLogResource, RoastLogPage } from "../features/log/components/roast-log-page";

export const Route = createFileRoute("/")({
  loader: () => preload(roastLogResource),
  component: RoastLogPage,
});
