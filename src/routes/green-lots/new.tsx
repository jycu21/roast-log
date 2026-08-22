import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { GreenLotSheet } from "../../features/green-lots/components/green-lot-sheet";

/** Same sheet as the edit route, with no lot to load. */
export const Route = createFileRoute("/green-lots/new")({
  component: NewGreenLotRoute,
});

function NewGreenLotRoute() {
  const navigate = useNavigate();
  return (
    <GreenLotSheet
      onDismiss={() => void navigate({ to: "/green-lots", search: true, resetScroll: false })}
    />
  );
}
