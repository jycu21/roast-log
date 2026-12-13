import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { API_PATH_ROOT } from "../api/contracts";

/**
 * Whether this visitor may change anything. The worker decides (Cloudflare
 * Access) and refuses every write from a visitor; this only lets the screens
 * hide what a visitor cannot use. A server without the session route (the
 * local Node API) has no sign-in, so it counts as editable.
 */
export function useSessionCanEdit(): boolean | null {
  const [canEdit, setCanEdit] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`${API_PATH_ROOT}/session`)
      .then(async (response) =>
        response.ok ? Boolean(((await response.json()) as { canEdit?: unknown }).canEdit) : true,
      )
      .catch(() => true)
      .then((value) => {
        if (live) setCanEdit(value);
      });
    return () => {
      live = false;
    };
  }, []);
  return canEdit;
}

const CanEdit = createContext(true);

export const CanEditProvider = ({ value, children }: { value: boolean; children: ReactNode }) => (
  <CanEdit.Provider value={value}>{children}</CanEdit.Provider>
);

/** False for a visitor: hide create, save and delete controls. */
export const useCanEdit = (): boolean => useContext(CanEdit);
