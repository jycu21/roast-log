import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type {
  GreenLot,
  WorklistProjection,
} from "../../../shared/api/contracts";

const EMPTY: WorklistProjection = {
  workItems: [],
  attention: { cupReferenceRoasts: [], recheckTolerance: [] },
};

/** Current work/attention plus the existing server-aggregated lot read model. */
export function useCurrentWork() {
  const [projection, setProjection] = useState<WorklistProjection>(EMPTY);
  const [lots, setLots] = useState<GreenLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let current = true;
    void Promise.all([api.worklist(), api.lots()])
      .then(([worklist, lotRead]) => {
        if (!current) return;
        setProjection(worklist);
        setLots(lotRead.lots);
      })
      .catch((reason: unknown) => {
        if (current)
          setError(
            reason instanceof Error
              ? reason
              : new Error("Could not load current work."),
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, []);

  return { projection, lots, loading, error };
}
