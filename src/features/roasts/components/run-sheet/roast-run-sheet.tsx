import { useQuery } from "@apollo/client/react";
import { RoastDetailQuery } from "../../graphql/roasts.graphql";
import { runSheetForRoast } from "../../lib/run-sheet-for-roast";
import { RunSheetView } from "./run-sheet";
import { RouteNotFound, RoutePending } from "../../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import { Modal } from "../../../../shared/ui/modal";

/**
 * The run sheet for a saved roast, fetched by id.
 *
 * Its own route rather than local state, because of where it gets read: on a
 * phone propped against the machine for ten minutes. Local state loses it to a
 * refresh, a back gesture, or anything else that touches the router — and it is
 * the one screen in the app you cannot afford to lose halfway through a roast.
 */
export function RoastRunSheet({
  roastId,
  onDismiss,
}: {
  roastId: string;
  onDismiss: () => void;
}) {
  const { data, loading, error } = useQuery(RoastDetailQuery, {
    variables: { id: roastId },
  });

  if (error) {
    return (
      <Modal onDismiss={onDismiss}>
        <AppErrorBoundary error={error} />
      </Modal>
    );
  }

  const roast = data?.roast;

  if (loading && !roast) {
    return (
      <Modal onDismiss={onDismiss}>
        <RoutePending />
      </Modal>
    );
  }

  if (!roast) {
    return (
      <Modal onDismiss={onDismiss}>
        <RouteNotFound
          title="No such roast."
          detail={`Nothing is on the books under ${roastId}.`}
        />
      </Modal>
    );
  }

  return (
    <RunSheetView sheet={runSheetForRoast(roast)} onDismiss={onDismiss} />
  );
}
