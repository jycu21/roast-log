import { useQuery } from "@apollo/client/react";
import { ShellStatsQuery } from "../graphql/roasts.graphql";

/**
 * The line at the right of the persistent nav: "14 roasts · 1 ready to cup".
 * Renders nothing until it has data — a shell that flickers a zero is worse
 * than one that stays quiet for 40ms.
 */
export function ShellStats() {
  const { data } = useQuery(ShellStatsQuery);
  const statuses = data?.roastFilterFacets.statuses;
  if (!statuses) return null;

  const total = statuses.reduce((sum, status) => sum + status.count, 0);
  const ready = statuses.find((status) => status.value === "READY")?.count ?? 0;

  return (
    <span className="font-mono text-11 text-muted">
      {total} roasts · {ready} ready to cup
    </span>
  );
}
