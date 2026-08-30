import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type { GreenLot } from "../../../shared/api/contracts";

/**
 * The green lots a roast can be planned against.
 *
 * Reads `GET /api/lots` directly rather than the roast context's lot summaries,
 * because planning shows the coffee's PHYSICAL MEASUREMENTS and the summary
 * carries only identity. It is the same table the planner reads a lot's density
 * and moisture out of, so the number beside the lot name and the number inside
 * the decision cannot differ.
 *
 * It is a second small reader of that endpoint — green-lots has its own — and
 * that is deliberate: features do not import each other, and a shared lots
 * cache would be a worse dependency than one four-line fetch. Nothing here
 * caches, merges or defaults a missing reading; null stays unmeasured.
 */
export function usePlannableLots() {
  const [lots, setLots] = useState<GreenLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let current = true;
    void api
      .lots()
      .then((read) => {
        if (current) setLots(read.lots);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setError(
          reason instanceof Error ? reason : new Error("Could not load green lots."),
        );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, []);

  return { lots, loading, error };
}
