import { useCallback, useEffect, useRef, useState } from "react";

export type Resource<T> =
  | { state: "loading" }
  | { state: "failed"; error: Error }
  | { state: "ready"; data: T };

/** What a page loads, and the key it loads it under. */
export interface ResourceSpec<T> {
  key: string;
  load: () => Promise<T>;
}

/**
 * Data a route loader fetched for the page it is about to show.
 *
 * The router waits for its loaders before it swaps pages and takes the view
 * transition snapshot, so a page that starts from this data animates in with
 * its content instead of an empty loading state.
 */
const fetched = new Map<string, { data: unknown; at: number }>();
const FRESH_MS = 10_000;

/** For a route loader. A failure is left for the page to load again and show. */
export async function preload<T>({ key, load }: ResourceSpec<T>): Promise<void> {
  try {
    fetched.set(key, { data: await load(), at: Date.now() });
  } catch {
    fetched.delete(key);
  }
}

const start = <T,>(key: string): Resource<T> => {
  const hit = fetched.get(key);
  return hit !== undefined && Date.now() - hit.at < FRESH_MS ? { state: "ready", data: hit.data as T } : { state: "loading" };
};

/**
 * Loads once per key and again on `reload`. `replace` takes a value the server
 * already returned, such as the answer to a save, without asking again. Starts
 * from what the route loader fetched for this key, when it fetched it.
 */
export function useResource<T>(load: () => Promise<T>, key: string) {
  const [current, setCurrent] = useState(() => ({ key, resource: start<T>(key) }));
  if (current.key !== key) setCurrent({ key, resource: start<T>(key) });
  const latest = useRef(load);
  latest.current = load;

  const settle = useCallback((resource: Resource<T>) => setCurrent((was) => ({ key: was.key, resource })), []);

  const reload = useCallback(async () => {
    try {
      settle({ state: "ready", data: await latest.current() });
    } catch (error) {
      settle({ state: "failed", error: error instanceof Error ? error : new Error(String(error)) });
    }
  }, [settle]);

  useEffect(() => {
    if (fetched.delete(key)) return;
    void reload();
  }, [key, reload]);

  const replace = useCallback((data: T) => settle({ state: "ready", data }), [settle]);
  return { resource: current.resource, reload, replace };
}
