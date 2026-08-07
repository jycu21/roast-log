import { useMemo, useState, type ReactNode } from "react";
import { QuickEntryIntentContext } from "./quick-entry-intent";

/** Sits above the router so the intent survives a navigation. */
export function QuickEntryIntentProvider({ children }: { children: ReactNode }) {
  const [requested, setRequested] = useState(false);

  const value = useMemo(
    () => ({
      requested,
      request: () => setRequested(true),
      clear: () => setRequested(false),
    }),
    [requested],
  );

  return (
    <QuickEntryIntentContext.Provider value={value}>
      {children}
    </QuickEntryIntentContext.Provider>
  );
}
