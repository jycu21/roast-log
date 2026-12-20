import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { Roaster } from "../api/contracts";
import { useResource, type Resource } from "../lib/use-resource";

const STORAGE_KEY = "roast-log.roaster";

interface CurrentRoaster {
  /** The roasters on the list: removed ones are left out. */
  roasters: Resource<Roaster[]>;
  /** Any roaster by id, deleted ones too, for the roasts and plans that name it. */
  byId: (roasterId: string | null) => Roaster | undefined;
  /**
   * Whether a roast on this roaster shows with the current one. A roast with
   * no roaster, or on a deleted one, shows with every roaster so it is never
   * out of sight.
   */
  showsWith: (roasterId: string | null) => boolean;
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
    const every = resource.state === "ready" ? resource.data : [];
    const list = every.filter((r) => !r.retired);
    const current = list.find((r) => r.id === selectedId) ?? mostRecentlyUsed(list);
    const roasters: Resource<Roaster[]> = resource.state === "ready" ? { ...resource, data: list } : resource;
    const byId = (roasterId: string | null) => every.find((r) => r.id === roasterId);
    const showsWith = (roasterId: string | null) =>
      current === null || roasterId === null || roasterId === current.id || byId(roasterId)?.retired === true;
    return { roasters, byId, showsWith, current, select, put, reload };
  }, [resource, selectedId, select, put, reload]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useCurrentRoaster(): CurrentRoaster {
  const value = useContext(Context);
  if (!value) throw new Error("useCurrentRoaster needs CurrentRoasterProvider.");
  return value;
}
