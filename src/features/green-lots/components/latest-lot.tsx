import { Navigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import { useResource } from "../../../shared/lib/use-resource";
import { LoadFailed } from "../../../shared/ui/poster/page";

export function LatestLot() {
  const { resource, reload } = useResource(api.greenLots, "green-lots");
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const [latest] = resource.data.lots;
  return latest === undefined
    ? <Navigate to="/green-lots/new" replace />
    : <Navigate to="/green-lots/$lotId" params={{ lotId: latest.id }} replace />;
}
