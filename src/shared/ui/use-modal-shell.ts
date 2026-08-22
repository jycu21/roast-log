import { useEffect, useRef } from "react";

/**
 * Escape-to-dismiss and a body scroll lock, for anything that covers the page.
 *
 * Kept apart from `Modal` because the design does not give every overlay the
 * same chrome: the roast and cupping sheets are top-aligned, content-sized and
 * full-bleed on a phone, while quick entry is a centred 560px card with a 2px
 * rule and its own padding. The behaviour is identical in both; the markup is
 * not, and forcing one component to be both would mean a prop per difference.
 *
 * TWO THINGS THIS GETS RIGHT, both of which it used to get wrong:
 *
 * 1. `overflow: hidden` alone does not hold the scroll position. The body stops
 *    being scrollable, the viewport clamps to the top, and restoring `overflow`
 *    on close does not bring the position back — so opening the edit form from
 *    halfway down the roast log threw you back to batch 15. The fix is the
 *    position-fixed pattern: pin the body at a negative offset equal to the
 *    current scroll, then scroll back to it on cleanup.
 *
 * 2. The effect must run ONCE per mount. `onDismiss` is nearly always an inline
 *    arrow, so listing it as a dependency re-ran the whole lock on every
 *    render — capturing a scroll offset of 0 the second time through and
 *    quietly discarding the real one. The callback lives in a ref instead.
 */
export function useModalShell(onDismiss: () => void): void {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss.current();
    };
    document.addEventListener("keydown", onKeyDown);

    const { body } = document;
    const scrollY = window.scrollY;
    const previous = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
    };

    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    // Without this the body collapses to its content width once it is fixed,
    // and the page visibly narrows behind the overlay.
    body.style.width = "100%";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      body.style.overflow = previous.overflow;
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.width = previous.width;
      window.scrollTo(0, scrollY);
    };
  }, []);
}
