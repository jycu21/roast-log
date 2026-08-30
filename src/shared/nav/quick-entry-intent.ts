import { createContext, useContext } from "react";

/**
 * "Quick entry" sits in every masthead, on pages owned by different features.
 *
 * The design puts the button in every section's masthead, and all of them open
 * the same overlay. Features never import each other (§2), so Home cannot
 * render the roast feature's form — and the form is state, not a route, so
 * there is no URL to link at either.
 *
 * What crosses the boundary instead is an intent: a boolean saying somebody
 * asked to log a roast. It is held above the router, so it survives the
 * navigation to /roasts, where the roast feature picks it up and renders the
 * form it owns. Nothing about the form itself leaves the feature.
 *
 * Deliberately not a URL param. Refreshing should land you on the roast log,
 * not reopen a half-typed form over it.
 *
 * The provider is in its own file so this one can export a hook — see
 * quick-entry-intent-provider.tsx.
 */

export type QuickEntryIntent = {
  /** True while a roast is being logged, or one has just been asked for. */
  requested: boolean;
  request: () => void;
  clear: () => void;
};

export const QuickEntryIntentContext = createContext<QuickEntryIntent | null>(
  null,
);

export function useQuickEntryIntent(): QuickEntryIntent {
  const value = useContext(QuickEntryIntentContext);
  if (!value) {
    throw new Error(
      "useQuickEntryIntent needs QuickEntryIntentProvider above it",
    );
  }
  return value;
}
