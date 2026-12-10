import { Navigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import { useResource } from "../../../shared/lib/use-resource";
import { LoadFailed } from "../../../shared/ui/poster/page";

/** The Cupping section opens the newest roast still waiting for a cupping, or the newest roast when all are cupped. */
export function LatestUncupped() {
  const { resource, reload } = useResource(() => api.roastRecords(), "roast-records");
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const roast = resource.data.find((r) => r.cuppedOn === null) ?? resource.data[0];
  return roast === undefined
    ? <Navigate to="/" replace />
    : <Navigate to="/roasts/$roastId/cupping" params={{ roastId: roast.id }} replace />;
}
