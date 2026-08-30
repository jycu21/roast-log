import { createFileRoute } from "@tanstack/react-router";

/**
 * Empty on purpose — the ledger lives in the parent layout, which renders it
 * whenever no roast is selected.
 */
export const Route = createFileRoute("/roasts/")({
  component: () => null,
});
