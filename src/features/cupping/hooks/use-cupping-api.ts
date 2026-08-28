import { useCallback, useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type { RoastDetailRest } from "../../../shared/api/contracts";

/**
 * The roast the sheet is cupping, over REST.
 *
 * Its own copy rather than the roasts feature's hook: features never import
 * each other (§2), and the duplication is a dozen lines against total
 * independence. What matters is that both read the same endpoint, so there is
 * one record of the roast and not two.
 */
export function useRoastDetail(roastId: string) {
  const [data, setData] = useState<RoastDetailRest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.roast(roastId));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason : new Error("Could not load this roast."),
      );
    } finally {
      setLoading(false);
    }
  }, [roastId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  return { data, loading, error, reload: load };
}
