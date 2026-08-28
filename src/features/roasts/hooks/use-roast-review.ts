import { useCallback, useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type { RoastEvent, RoastReview } from "../../../shared/api/contracts";

/**
 * A roast's captured events and its empirical review, over REST.
 *
 * Two requests rather than one because they have different lifetimes: events
 * change while a roast is running, and the review changes days later when
 * somebody tastes it. Folding them into one endpoint would make marking a crack
 * refetch a tasting note.
 *
 * A failure here must never take the roast down with it. The roast itself comes
 * from GraphQL and is already on screen; this layer adds to it, so its error is
 * reported in place and everything else keeps working.
 */
export function useRoastReview(roastId: string) {
  const [events, setEvents] = useState<RoastEvent[]>([]);
  const [review, setReview] = useState<RoastReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [nextEvents, nextReview] = await Promise.all([
        api.roastEvents(roastId),
        api.review(roastId),
      ]);
      setEvents(nextEvents);
      setReview(nextReview);
    } catch (reason: unknown) {
      setError(
        `Could not load this roast's record. ${reason instanceof Error ? reason.message : "Unknown error."}`,
      );
    } finally {
      setLoading(false);
    }
  }, [roastId]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    void load().then(() => {
      if (!current) setLoading(false);
    });
    return () => {
      current = false;
    };
  }, [load]);

  return { events, review, error, loading, reload: load };
}
