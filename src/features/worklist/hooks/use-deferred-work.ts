import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type { DeferredWorkItem } from "../../../shared/api/contracts";

/**
 * The deferred work list, over REST.
 *
 * Its failure is deliberately quiet: current work is the page's primary job,
 * so a deferred-work hiccup must not take the whole tab down. An empty list and
 * a reported error are better than a blank page.
 */
export function useDeferredWork() {
  const [items, setItems] = useState<DeferredWorkItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void api
      .workItems()
      .then((read) => {
        if (current) setItems(read);
      })
      .catch((reason: unknown) => {
        if (current)
          setError(
            reason instanceof Error ? reason.message : "Could not load later work.",
          );
      });
    return () => {
      current = false;
    };
  }, []);

  return { items, error };
}
