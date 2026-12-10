import { Navigate, redirect } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import { useResource } from "../../../shared/lib/use-resource";
import { LoadFailed } from "../../../shared/ui/poster/page";

type Lots = Awaited<ReturnType<typeof api.greenLots>>["lots"];

/** Green lots opens the newest lot, or Add green lot when there is none. */
const latestLot = (lots: Lots) => {
  const [latest] = lots;
  return latest === undefined
    ? ({ to: "/green-lots/new", replace: true } as const)
    : ({ to: "/green-lots/$lotId", params: { lotId: latest.id }, replace: true } as const);
};

/**
 * For the route loader: go straight to the lot, so the section opens in one
 * page change. On a failed load it returns, and the page shows the failure.
 */
export async function openLatestLot(): Promise<void> {
  const lots = await api.greenLots().then((list) => list.lots, () => null);
  if (lots !== null) throw redirect(latestLot(lots));
}

export function LatestLot() {
  const { resource, reload } = useResource(api.greenLots, "green-lots");
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  return <Navigate {...latestLot(resource.data.lots)} />;
}
