import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type { RoastListRow } from "../../../shared/api/contracts";

/**
 * The "recently cupped" panel, over REST.
 *
 * It is a ROAST LIST, and roast lists have one owner: GET /api/roasts, which
 * already returns batch, lot, DTR and cup total in one projection. Asking
 * GraphQL for the same six rows meant two transports describing the same roasts
 * from two code paths, which is precisely how they drift.
 *
 * The board above it is untouched. `attention` and `workItems` are the server's
 * judgement about what needs doing, not a list of roasts, and no REST endpoint
 * answers that question today.
 *
 * Its failure is quiet on purpose: a panel under the board must not take the
 * page down with it.
 */
export function useRecentlyCupped(limit = 6) {
  const [rows, setRows] = useState<RoastListRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void api
      .roasts({ filter: { status: ["CUPPED"] }, first: limit })
      .then((read) => {
        if (current) setRows(read.rows);
      })
      .catch((reason: unknown) => {
        if (current)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not load recently cupped roasts.",
          );
      });
    return () => {
      current = false;
    };
  }, [limit]);

  return { rows, error };
}
