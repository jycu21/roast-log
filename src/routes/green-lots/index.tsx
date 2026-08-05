import { createFileRoute } from "@tanstack/react-router";

/** Empty on purpose — the table lives in the parent layout (§2). */
export const Route = createFileRoute("/green-lots/")({
  component: () => null,
});
