import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { Roaster } from "../api/contracts";
import { useResource, type Resource } from "../lib/use-resource";

const STORAGE_KEY = "roast-log.roaster";

interface CurrentRoaster {
  roasters: Resource<Roaster[]>;
  /** The roaster the header has selected: the log, plans and roasts follow it. */
  current: Roaster | null;
  select: (roasterId: string) => void;
  /** Takes a roaster the server just returned in place of the listed one. */
  put: (roaster: Roaster) => void;
  reload: () => Promise<void>;
}

const Context = createContext<CurrentRoaster | null>(null);

const stored = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

/** With nothing chosen yet, open on the roaster used last, else the first. */
export const mostRecentlyUsed = (list: readonly Roaster[]): Roaster | null =>
  list.reduce<Roaster | null>(
    (best, r) => (best === null || (r.lastUsedAt ?? "") > (best.lastUsedAt ?? "") ? r : best),
    null,
  );

export function CurrentRoasterProvider({ children }: { children: ReactNode }) {
  const { resource, reload, replace } = useResource(api.roasters, "roasters");
  const [selectedId, setSelectedId] = useState<string | null>(stored);

  const select = useCallback((roasterId: string) => {
    setSelectedId(roasterId);
    try {
      localStorage.setItem(STORAGE_KEY, roasterId);
    } catch {
      // Private mode: the choice lasts for this visit only.
    }
  }, []);

  const put = useCallback(
    (roaster: Roaster) => {
      if (resource.state !== "ready") return;
      const known = resource.data.some((r) => r.id === roaster.id);
      replace(known ? resource.data.map((r) => (r.id === roaster.id ? roaster : r)) : [...resource.data, roaster]);
    },
    [resource, replace],
  );

  const value = useMemo<CurrentRoaster>(() => {
    const list = resource.state === "ready" ? resource.data : [];
    const current = list.find((r) => r.id === selectedId) ?? mostRecentlyUsed(list);
    return { roasters: resource, current, select, put, reload };
  }, [resource, selectedId, select, put, reload]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useCurrentRoaster(): CurrentRoaster {
  const value = useContext(Context);
  if (!value) throw new Error("useCurrentRoaster needs CurrentRoasterProvider.");
  return value;
}
