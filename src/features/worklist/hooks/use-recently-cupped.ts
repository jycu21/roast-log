import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type { RoastListRow } from "../../../shared/api/contracts";

/**
 * The "recently cupped" panel, over REST.
 *
 * It is a ROAST LIST, and roast lists have one owner: GET /api/roasts, which
 * already returns batch, lot, DTR and cup total in one projection. A second
 * transport describing the same rows is precisely how they drift.
 *
 * The board above it is a different server projection: `attention` and current
 * work are the server's judgement about what needs doing, not a roast list.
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
