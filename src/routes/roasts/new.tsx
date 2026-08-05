import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { QuickEntry } from "../../features/roasts/components/quick-entry/quick-entry";

/**
 * Quick entry as a route, for the same reasons as the details modal (§5): it
 * survives a refresh and dismisses with the back button.
 *
 * Not named in §2's tree — the scaffold lists `quick-entry/` as a component but
 * gives it no route. Making it a sibling modal keeps every overlay in this
 * feature on one mechanism rather than reintroducing local `isOpen` state for
 * exactly one of them.
 */
export const Route = createFileRoute("/roasts/new")({
  component: QuickEntryRoute,
});

function QuickEntryRoute() {
  const navigate = useNavigate();
  return (
    <QuickEntry
      onDismiss={() => void navigate({ to: "/roasts", search: true })}
    />
  );
}
