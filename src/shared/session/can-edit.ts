import { useEffect, useState } from "react";
import { API_PATH_ROOT } from "../api/contracts";

/**
 * Whether this visitor may change anything. The worker decides (Cloudflare
 * Access); this only lets the header say so. A server without the session
 * route (the local Node API) has no sign-in, so it counts as editable.
 */
export function useCanEdit(): boolean | null {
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
