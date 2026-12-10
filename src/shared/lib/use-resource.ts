import { useCallback, useEffect, useRef, useState } from "react";

export type Resource<T> =
  | { state: "loading" }
  | { state: "failed"; error: Error }
  | { state: "ready"; data: T };

/**
 * Loads once per key and again on `reload`. `replace` takes a value the server
 * already returned, such as the answer to a save, without asking again.
 */
export function useResource<T>(load: () => Promise<T>, key: string) {
  const [resource, setResource] = useState<Resource<T>>({ state: "loading" });
  const latest = useRef(load);
  latest.current = load;

  const reload = useCallback(async () => {
    try {
      setResource({ state: "ready", data: await latest.current() });
    } catch (error) {
      setResource({ state: "failed", error: error instanceof Error ? error : new Error(String(error)) });
    }
  }, []);

  useEffect(() => {
    setResource({ state: "loading" });
    void reload();
  }, [key, reload]);

  const replace = useCallback((data: T) => setResource({ state: "ready", data }), []);
  return { resource, reload, replace };
}
