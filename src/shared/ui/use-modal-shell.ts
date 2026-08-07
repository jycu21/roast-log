import { useEffect } from "react";

/**
 * Escape-to-dismiss and a body scroll lock, for anything that covers the page.
 *
 * Kept apart from `Modal` because the design does not give every overlay the
 * same chrome: the roast and cupping sheets are top-aligned, content-sized and
 * full-bleed on a phone, while quick entry is a centred 560px card with a 2px
 * rule and its own padding. The behaviour is identical in both; the markup is
 * not, and forcing one component to be both would mean a prop per difference.
 */
export function useModalShell(onDismiss: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    document.addEventListener("keydown", onKeyDown);

    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
    };
  }, [onDismiss]);
}
