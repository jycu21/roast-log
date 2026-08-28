import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CompareRoasts } from "../../features/roasts/components/roast-details/compare-roasts";

/**
 * A comparison always starts FROM a roast, which is why it hangs off one rather
 * than being a screen you open cold and fill in. Closing returns to the roast
 * you were reading.
 */
export const Route = createFileRoute("/roasts/$roastId/compare")({
  component: CompareRoute,
});

function CompareRoute() {
  const { roastId } = Route.useParams();
  const navigate = useNavigate();

  return (
    <CompareRoasts
      roastId={roastId}
      onDismiss={() =>
        void navigate({
          to: "/roasts/$roastId",
          params: { roastId },
          search: true,
          resetScroll: false,
        })
      }
    />
  );
}
