import { Navigate, redirect } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import { useResource } from "../../../shared/lib/use-resource";
import { LoadFailed } from "../../../shared/ui/poster/page";

type Roasts = Awaited<ReturnType<typeof api.roastRecords>>;

/** The Cupping section opens the newest roast still waiting for a cupping, or the newest roast when all are cupped. */
const latestUncupped = (roasts: Roasts) => {
  const roast = roasts.find((r) => r.cuppedOn === null) ?? roasts[0];
  return roast === undefined
    ? ({ to: "/", replace: true } as const)
    : ({ to: "/roasts/$roastId/cupping", params: { roastId: roast.id }, replace: true } as const);
};

/**
 * For the route loader: go straight to the roast, so the section opens in one
 * page change. On a failed load it returns, and the page shows the failure.
 */
export async function openLatestUncupped(): Promise<void> {
  const roasts = await api.roastRecords().then((list) => list, () => null);
  if (roasts !== null) throw redirect(latestUncupped(roasts));
}

export function LatestUncupped() {
  const { resource, reload } = useResource(() => api.roastRecords(), "roast-records");
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  return <Navigate {...latestUncupped(resource.data)} />;
}
