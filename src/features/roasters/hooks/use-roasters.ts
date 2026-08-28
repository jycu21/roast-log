import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type { Machine } from "../../../shared/api/contracts";

/** Durable machine catalogue read used by both planning and Roasters. */
export function useRoasters() {
  const [roasters, setRoasters] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let current = true;
    void api
      .machines()
      .then((read) => {
        if (current) setRoasters(read);
      })
      .catch((reason: unknown) => {
        if (current)
          setError(
            reason instanceof Error
              ? reason
              : new Error("Could not load the machine catalogue."),
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, []);

  return { roasters, loading, error };
}
